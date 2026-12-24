// Drawmer M500 dynamics processor (OS 3.27): the editor from its firmware (see docs/devices/drawmer-m500.md). Every
// value's text is what its LCD shows (drawmer-m500-fw.js, drawn by the firmware in an emulator); the messages are in
// drawmer-m500-common.js. The unit has no message for one parameter, so patches are edited here and sent whole:
//   type 1   the patch of the channel being edited on the unit (its edit memory)
//   type 3   the 50 user patches (2: patches 41-50); one patch is stored by reading them, changing it, writing them
//   type 4 / 8, 5   the current recorded gate envelope and its name, the 16 envelopes
//   type 6   the functions (settings)
//   program change n   plays patch n + 1 (1-50 user, 51-128 factory)

import { emptyReport } from '../../core/mainlib/common.js';
import { h } from '../../core/ui/dom.js';
import { fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import { needsUnit } from './unit-presets.js';
import { varied } from './neutral-values.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { programChoices } from '../generic/program-list.js';
import { FIRMWARE, LISTS, TEMPLATE, PRESET_NAMES, FUNCTIONS } from './drawmer-m500-fw.js';
import * as M from './drawmer-m500-common.js';

export { FIRMWARE, LISTS, PRESET_NAMES };
const { T, PATCH, USER, ENVELOPE, ENVELOPES, SHAPE } = M;
const FAMILY = 'drawmer-m500';
const FACTORY = 78;
/** A function byte's place in a type 6 dump, whose first byte is 6001h. */
const F = (a) => a - 0x6001;
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const devOf = (ctx) => (ctx?.deviceId ?? 0) & 0x7f;
const chOf = (ctx) => (ctx?.channel ?? 0) & 15;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

const template = fromBase64(TEMPLATE);

// ------------------------------------------------------------------ names
const CHARS = range(0x20, 0x7a).map((c) => String.fromCharCode(c)).join('');
const nameAt = (d, at) => String.fromCharCode(...Array.from(d.subarray(at, at + 10), (c) => (c >= 0x20 && c <= 0x7e ? c : 0x20))).replace(/\s+$/, '');
/** Ten characters; the first is a capital (the TITLE page's own range stops at Z there). */
function setNameAt(d, at, text) {
  const t = [...String(text ?? '')].filter((ch) => CHARS.includes(ch)).join('').padEnd(10).slice(0, 10);
  for (let i = 0; i < 10; i++) d[at + i] = (i ? t[i] : t[i].toUpperCase()).charCodeAt(0);
  return d;
}
export const nameOf = (d) => nameAt(d, 0);

// ------------------------------------------------------------------ effects and their order
const FX = [null, 'De-Ess', 'Gate', 'Expand', 'Comp', 'Limit', 'Pan', 'Fade'];
/** What may follow each effect (OS table A368, bit 0 = De-Ess): the ASSIGN page takes no other effect after it. */
const AFTER = [0x7f, 0xf2, 0xe1, 0xf9, 0xf2, 0xe2, 0xc0, 0x20];
const O = { partner: 0x0a, check: M.CHECK, select: 0x1b, mask: 0x23, order: 0x24 };
const SLOTS = 5; // the rules leave no chain longer than five
const slotOf = (d, k) => (d[O.order + (k >> 1)] >> (k & 1 ? 4 : 0)) & 15;
export const orderOf = (d) => { const out = []; for (let k = 0; k < 6; k++) { const x = slotOf(d, k); if (!x || x > 7) break; out.push(x); } return out; };
/** The effects that may come after a chain. */
export const allowedAfter = (chain) => {
  const mask = chain.reduce((m, x) => m & AFTER[x], AFTER[0]);
  return range(1, 7).filter((x) => mask & (1 << (x - 1)) && !chain.includes(x));
};
/** Write an effect chain as ASSIGN does (what the rules do not allow is left out): the order, the LED mask, the selected effect. */
export function setOrder(d, chain) {
  const ok = [];
  for (const x of chain) if (x && allowedAfter(ok).includes(x)) ok.push(x);
  d.fill(0, O.order, O.order + 3);
  ok.forEach((x, k) => { d[O.order + (k >> 1)] |= x << (k & 1 ? 4 : 0); });
  d[O.mask] = ok.reduce((m, x) => m | (1 << (x - 1)), 0);
  d[O.select] = ok.length ? ok[0] - 1 : 0;
  if (ok.includes(4)) for (const [o, lo] of [[0x5c, 2], [0x5d, 0x13]]) if (d[o] < lo) d[o] = lo; // the De-Ess and the Comp share their bytes
  return ok;
}
const has = (d, fx) => orderOf(d).includes(fx);

// ------------------------------------------------------------------ the patch's parameters
const optionsOf = (key) => { const L = LISTS[key]; return L.texts.map((t, i) => [L.lo + i, t]); };
/** A parameter from the firmware's list `key`; show(d) false hides it. */
function P(key, label, group, x = {}) {
  const { show, ...rest } = x;
  const L = LISTS[key];
  return {
    key, label, group, offset: L.offset, options: optionsOf(key), control: 'list', ...rest,
    ...(show ? { dynamic: (d) => (show(d) ? {} : { hidden: true }) } : {}),
  };
}
/** A stored value outside its page's range (factory patches have a few): shown as the unit shows it. */
const withStored = (key, textFor, show = () => true) => (d) => {
  if (!show(d)) return { hidden: true };
  const v = d[LISTS[key].offset];
  const t = LISTS[key].texts[v - LISTS[key].lo] === undefined ? textFor(v) : null;
  return t ? { options: [...optionsOf(key), [v, t]] } : {};
};
/** The M500 keeps the expander's threshold at or below the compressor's, and that below the limiter's, whatever the
 *  chain holds; moving one moves the others as far as needed. */
export function keepThresholds(d, moved) {
  const E = 0x52, C = 0x5b, L = 0x68;
  if (moved === C) { if (d[E] > d[C]) d[E] = d[C]; if (d[L] <= d[C]) d[L] = d[C] + 1; } else if (moved === L) { if (d[C] >= d[L]) d[C] = d[L] - 1; if (d[E] > d[C]) d[E] = d[C]; } else { if (d[C] < d[E]) d[C] = d[E]; if (d[L] <= d[C]) d[L] = d[C] + 1; }
}
const pushes = (offset) => ({ after: (d) => keepThresholds(d, offset), help: 'The M500 keeps Expand at or below Comp / De-Ess, and Limit above them: the other thresholds move along' });
/** With the Soft knee the ratio is shown in ten steps (Sft:0 - Sft:9); the hard ratio stays in brackets to tell values apart. */
const ratioList = (n, hard, soft) => (d) => {
  if (!has(d, n)) return { hidden: true };
  return d[0x60] ? { options: LISTS[soft].texts.map((t, i) => [LISTS[soft].lo + i, `${t} (${LISTS[hard].texts[i]})`]) } : {};
};
const fx = (n, and = null) => (d) => has(d, n) && (!and || and(d));
const recorded = (d) => d[0x4a] === 1;
const normalGate = fx(2, (d) => !recorded(d));
const recordedGate = fx(2, recorded);
const noteGate = (d) => d[0x46] === 2;
const panTrig = fx(6, (d) => d[0x73] !== 0);

/** The filter page is a bar over a scale of 100 Hz to 35 kHz, 54 steps; the frequencies are read off that scale. */
export const filterHz = (step) => 100 * 350 ** (step / 53);
const hzText = (step) => { const f = filterHz(step); return f < 1000 ? `${Math.round(f / 5) * 5} Hz` : `${(f / 1000).toFixed(f < 10000 ? 2 : 1)} kHz`; };
const filterList = (lo, hi) => range(lo, hi).map((v) => [v, hzText(v)]);

const slotName = (v) => (v <= USER ? `0:${v - 1}` : `1:${v - USER - 1}`);
const PRESET_KEYS = new Map(PRESET_NAMES.map((n, i) => [`1:${i}`, n]));
function partnerOptions(ctx) {
  const names = new Map(PRESET_KEYS);
  ctx?.names?.patch?.forEach?.((n, k) => { if (String(k).startsWith('0:')) names.set(k, n); });
  return [[0, 'None (one channel)'], [0xff, 'Stereo (this patch in both)'],
    ...programChoices(null, { values: range(1, USER + FACTORY), label: String, names, slot: (v) => slotName(v).split(':').map(Number) })];
}
const orderParams = range(0, SLOTS - 1).map((k) => ({
  key: `fx${k + 1}`, label: `Effect ${k + 1}`, group: 'Effects', offset: O.order + (k >> 1), shift: k & 1 ? 4 : 0, bits: 4,
  options: FX.map((n, i) => [i, n ?? '-']),
  help: 'ASSIGN: the effects from input to output. The list holds what the M500 allows after the ones before',
  dynamic: (d) => {
    const chain = orderOf(d);
    if (k > chain.length) return { hidden: true };
    const next = allowedAfter(chain.slice(0, k));
    if (!next.length && !chain[k]) return { hidden: true };
    return { options: [[0, '-'], ...next.map((x) => [x, FX[x]])] };
  },
  after: (d) => { setOrder(d, range(0, SLOTS - 1).map((i) => slotOf(d, i))); },
}));

const params = [
  { key: 'partner', label: 'Other channel', group: 'Patch', offset: O.partner, options: partnerOptions(null), dynamic: (_d, ctx) => ({ options: partnerOptions(ctx) }), help: 'What the other channel loads with this patch: nothing, the same patch (a stereo patch) or a patch of its own' },
  P('makeup', 'MAKUP', 'Patch', { help: 'Make-up gain; Auto follows the compressor' }),
  P('output', 'OUTPUT', 'Patch', { help: 'Output level' }),
  ...orderParams,
  // De-Ess (it shares its bytes with the Comp; a chain holds only one of the two)
  P('deThresh', 'THRSH', 'De-Ess', { show: fx(1), ...pushes(0x5b) }), P('deRatio', 'RATIO', 'De-Ess', { dynamic: ratioList(1, 'deRatio', 'deSoft') }),
  P('deAttack', 'ATACK', 'De-Ess', { show: fx(1) }), P('deHold', 'HOLD', 'De-Ess', { show: fx(1) }),
  P('deRelease', 'RLEASE', 'De-Ess', { show: fx(1) }), P('deKnee', 'TYPE (knee)', 'De-Ess', { show: fx(1) }),
  P('deType', 'TYPE', 'De-Ess', { show: fx(1), help: '"1<--" as the M500 shows it: these types work with a De-Ess in the other channel ("De-ess reqd other Ch")' }),
  // Gate
  P('gThresh', 'THRESH', 'Gate', { show: fx(2) }),
  P('gAttack', 'ATACK', 'Gate', { show: normalGate }), P('gHold', 'HOLD', 'Gate', { show: normalGate }),
  P('gDecay', 'DECAY', 'Gate', { show: normalGate }), P('gRange', 'RANGE', 'Gate', { show: normalGate }),
  P('gPeak', 'PeakLEVEL', 'Gate', { show: normalGate }), P('gPeakTime', 'PeakTIME', 'Gate', { show: normalGate }), P('gPeakDecay', 'PeakDECAY', 'Gate', { show: normalGate }),
  P('gRate', 'RATE', 'Gate', { show: recordedGate, help: 'How long the recorded envelope plays' }),
  P('gDir', 'DIR', 'Gate', { show: recordedGate, help: 'Forward or reverse' }),
  P('gEnv', 'Envelope NUM', 'Gate', { show: recordedGate, help: 'The recorded envelope (Envelope page)' }),
  P('gTrigger', 'TRIGGER', 'Gate', {
    show: fx(2),
    after: (d, v) => { if (v === 2 && d[0x48] > 0x55) d[0x48] = 0x55; }, // as the TRIGGER page does
  }),
  P('gPreDelay', 'PreDELAY', 'Gate', { show: fx(2) }),
  P('gRetrig', 'ReTrig TIME', 'Gate', { dynamic: withStored('gRetrig', (v) => LISTS.gPreDelay.texts[v - LISTS.gPreDelay.lo], fx(2, (d) => !noteGate(d))) }),
  P('gNoteMode', 'Note', 'Gate', { show: fx(2, noteGate), help: 'With MIDInote: Normal, or Sustain (the gate stays open while the note is held)' }),
  P('gSide', 'ReTrig A / B', 'Gate', { show: fx(2, (d) => !noteGate(d)), help: 'The letter between ReTrig TIME and LEVEL on the TRIGGER page' }),
  P('gLevel', 'ReTrig LEVEL', 'Gate', { show: fx(2, (d) => !noteGate(d)) }),
  P('gFunction', 'FUNCTION', 'Gate', { show: normalGate, help: 'Gate or Duck; a recorded gate is always a gate' }), P('gKey', 'KeySOURCE', 'Gate', { show: fx(2), help: 'IntFiltr and ExtFiltr: the input or the key jack, through the filter' }),
  P('gType', 'TYPE', 'Gate', { show: fx(2), help: 'Recorded: a recorded envelope in place of attack, hold and decay' }),
  // Expander, compressor, limiter
  P('eThresh', 'THRSH', 'Expand', { show: fx(3), ...pushes(0x52) }), P('eRatio', 'RATIO', 'Expand', { show: fx(3) }), P('eAttack', 'ATACK', 'Expand', { show: fx(3) }),
  P('eHold', 'HOLD', 'Expand', { show: fx(3) }), P('eRelease', 'RLESE', 'Expand', { show: fx(3) }),
  P('eRange', 'RANGE', 'Expand', { show: fx(3), help: 'The M500 shows less when threshold and ratio cannot reach this range' }),
  P('cThresh', 'THRSH', 'Comp', { show: fx(4), ...pushes(0x5b) }), P('cRatio', 'RATIO', 'Comp', { dynamic: ratioList(4, 'cRatio', 'cSoft') }), P('cAttack', 'ATACK', 'Comp', { show: fx(4) }),
  P('cHold', 'HOLD', 'Comp', { show: fx(4) }), P('cRelease', 'RLEASE', 'Comp', { show: fx(4) }), P('cKnee', 'TYPE', 'Comp', { show: fx(4) }),
  P('lThresh', 'THRESH', 'Limit', { show: fx(5), ...pushes(0x68) }), P('lRatio', 'RATIO', 'Limit', { show: fx(5) }), P('lAttack', 'ATACK', 'Limit', { show: fx(5) }),
  P('lHold', 'HOLD', 'Limit', { show: fx(5) }), P('lRelease', 'RELEASE', 'Limit', { show: fx(5) }),
  // Pan
  P('pRate', 'RATE', 'Pan', { show: fx(6) }), P('pRange', 'RANGE', 'Pan', { show: fx(6) }), P('pWave', 'WAVE', 'Pan', { show: fx(6) }), P('pPhase', 'PHASE', 'Pan', { show: fx(6) }),
  P('pTrigger', 'Trig SOURCE', 'Pan', { show: fx(6) }),
  P('pRetrig', 'ReTrig TIME', 'Pan', { show: panTrig }), P('pPos', 'ReTrig POS', 'Pan', { show: panTrig, help: 'Where a trigger starts the pan: left 9< to >9 right' }),
  P('pThresh', 'THRSH', 'Pan', { show: fx(6, (d) => d[0x73] === 1), help: 'The level that triggers (Audio)' }),
  P('pAttack', 'EnvATTACK', 'Pan', { show: panTrig }), P('pDecay', 'EnvDECAY', 'Pan', { show: panTrig }),
  // Fade
  P('fUp', 'UP', 'Fade', { show: fx(7) }), P('fDown', 'DOWN', 'Fade', { show: fx(7) }), P('fRange', 'RANGE', 'Fade', { show: fx(7) }), P('fTrigger', 'TRIGGER', 'Fade', { show: fx(7) }),
  P('fMinutes', 'Timer min', 'Fade', { show: fx(7, (d) => d[0x7c] === 2) }), P('fSeconds', 'Timer sec', 'Fade', { show: fx(7, (d) => d[0x7c] === 2) }),
  // Filter, links, MIDI
  { key: 'fLow', label: 'From', group: 'Filter', offset: 0x2f, control: 'list', options: filterList(0, 0x2c), after: (d) => { if (d[0x2e] <= d[0x2f]) d[0x2e] = d[0x2f] + 1; }, help: 'The left end of the FILTR bar' },
  { key: 'fHigh', label: 'To', group: 'Filter', offset: 0x2e, control: 'list', options: filterList(1, 0x35), after: (d) => { if (d[0x2f] >= d[0x2e]) d[0x2f] = d[0x2e] - 1; }, help: 'The right end of the FILTR bar' },
  P('linkGate', 'GATE', 'Links'), P('linkExp', 'EXP', 'Links'), P('linkFade', 'FADE', 'Links', { dynamic: withStored('linkFade', () => 'On') }), P('linkDyn', 'Ds/Cp/Lm', 'Links', { help: 'De-Ess, Comp and Limit of the two channels' }),
  P('linkIns', 'INs', 'Links', { after: (d, v) => { if (v === 2) { d[0x29] = 2; d[0x2a] = 1; d[0x2b] = 1; d[0x2c] = 1; } }, help: 'Ster: the M500 also turns the four links on' }), P('linkOuts', 'OUTs', 'Links'),
  P('splitLow', 'Split LOW', 'MIDI', { help: 'The lowest note that triggers this channel' }), P('splitHigh', 'Split HIGH', 'MIDI', { help: 'The highest note that triggers this channel' }),
  P('gateSend', 'GATE SEND', 'MIDI', { help: 'What the M500 sends when the gate opens', dynamic: withStored('gateSend', (v) => `Note (value ${v})`) }),
  P('beats', 'TRIG TIME beats', 'MIDI', { after: (d) => { if (!d[0x18] && !d[0x19]) d[0x19] = 1; }, help: 'With MIDIbeat: a trigger every so many beats and clock frames (24 a beat)' }),
  P('frames', 'TRIG TIME frames', 'MIDI', { after: (d) => { if (!d[0x18] && !d[0x19]) d[0x19] = 1; }, help: 'With MIDIbeat: clock frames (24 a beat) added to the beats' }),
];
const GROUPS = [...new Set(params.map((p) => p.group))];
const groupInfo = {
  ...Object.fromEntries(GROUPS.map((g) => [g, { envelope: false }])),
  Effects: { note: 'Only the chosen effects have a card below.', envelope: false },
  Filter: { note: 'For the De-Ess and the gate\'s key (IntFiltr, ExtFiltr). The M500 shows a bar on a 100 Hz - 35 kHz scale, no numbers.', envelope: false },
};
/** Every value inside the range its page gives it, the chain by the rules, the check byte right. */
export function fit(d) {
  const out = Uint8Array.from(d.subarray(0, PATCH));
  for (const [key, L] of Object.entries(LISTS)) {
    if (L.offset >= 0x6000 || ['gNoteMode', 'deRatio', 'deAttack', 'deSoft', 'cSoft'].includes(key)) continue;
    let lo = L.lo;
    if (key === 'cRatio') lo = LISTS.deRatio.lo; if (key === 'cAttack') lo = LISTS.deAttack.lo;
    const hi = L.lo + L.texts.length - 1;
    if (key === 'pPos' && !out[L.offset]) out[L.offset] = 0x0a; // as the unit loads it: the middle
    if (out[L.offset] < lo) out[L.offset] = lo; else if (out[L.offset] > hi) out[L.offset] = hi;
  }
  if (out[0x2e] > 0x35) out[0x2e] = 0x35; if (!out[0x2e]) out[0x2e] = 1;
  if (out[0x2f] >= out[0x2e]) out[0x2f] = Math.min(0x2c, out[0x2e] - 1);
  if (!out[0x18] && !out[0x19]) out[0x19] = 1;
  if (out[O.partner] > USER + FACTORY && out[O.partner] !== 0xff) out[O.partner] = 0;
  setOrder(out, orderOf(out));
  keepThresholds(out, 0x52);
  for (let i = 0; i < 10; i++) if (out[i] < 0x20 || out[i] > 0x7e) out[i] = 0x20;
  return M.sealed(out);
}
export const initPatch = () => fit(setNameAt(Uint8Array.from(template), 0, 'Init Patch'));

// ------------------------------------------------------------------ the translator
/** A list's text as a number: dB, a ratio (x:1 or 1:x), or milliseconds. */
const num = (text) => {
  const r = /^(?:1:)?([\d.]+)(?::1)?$/.exec(text);
  if (r) return parseFloat(r[1]);
  const m = /^([+-]?[\d.]+) (dB|us|ms|s)$/.exec(text);
  return m ? parseFloat(m[1]) * ({ us: 0.001, s: 1000 }[m[2]] ?? 1) : NaN;
};
const textOf = (d, key) => LISTS[key].texts[d[LISTS[key].offset] - LISTS[key].lo];
const read = (d, key) => { const n = num(textOf(d, key)); return Number.isFinite(n) ? n : null; };
const put = (d, key, want, log = false) => {
  const L = LISTS[key];
  let best = -1, err = Infinity;
  L.texts.forEach((t, i) => { const n = num(t); if (!Number.isFinite(n)) return; const e = Math.abs(log ? Math.log((n || 1e-3) / (want || 1e-3)) : n - want); if (e < err) { err = e; best = i; } });
  if (best >= 0) d[L.offset] = L.lo + best;
};
// a stage's values: [M500 list prefix, names in the common form]
const STAGES = {
  3: ['expander', { threshold: 'eThresh', ratio: 'eRatio', attack: 'eAttack', hold: 'eHold', release: 'eRelease', range: 'eRange' }],
  4: ['compressor', { threshold: 'cThresh', ratio: 'cRatio', attack: 'cAttack', hold: 'cHold', release: 'cRelease' }],
  1: ['de-esser', { threshold: 'deThresh', ratio: 'deRatio', attack: 'deAttack', hold: 'deHold', release: 'deRelease' }],
  5: ['limiter', { threshold: 'lThresh', ratio: 'lRatio', attack: 'lAttack', hold: 'lHold', release: 'lRelease' }],
  2: ['gate', { threshold: 'gThresh', attack: 'gAttack', hold: 'gHold', release: 'gDecay', range: 'gRange' }],
};
const TIMES = new Set(['attack', 'hold', 'release', 'ratio']);
function toCommon(d0) {
  const d = Uint8Array.from(d0.subarray(0, PATCH));
  const chain = orderOf(d);
  const effects = {};
  const stages = chain.filter((x) => STAGES[x]).map((x) => {
    const [type, keys] = STAGES[x];
    const s = { type };
    for (const [name, key] of Object.entries(keys)) { const v = read(d, key); s[name] = v === null ? textOf(d, key) : v; }
    if (x === 4 || x === 1) s.knee = d[0x60] ? 'soft' : 'hard';
    return s;
  });
  if (stages.length) effects.dynamics = { type: stages.map((s) => s.type).join(' + '), level: 1, stages, makeup: read(d, 'makeup') ?? 'Auto', output: read(d, 'output') };
  if (chain.includes(6)) effects.modulation = { type: `Pan ${textOf(d, 'pWave')}`, level: read(d, 'pRange') / 60, periodMs: read(d, 'pRate') };
  if (chain.includes(7)) effects.fade = { upMs: read(d, 'fUp'), downMs: read(d, 'fDown') };
  return {
    model: 1, kind: 'effect', name: nameOf(d), effects,
    extra: { family: FAMILY, model: 'M500', chain: chain.map((x) => FX[x]), data: Array.from(d), match: hashBytes(d.filter((_, i) => i !== O.check)) },
  };
}
function fromCommon(c, base) {
  const r = emptyReport();
  const x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === PATCH) {
    r.mapped.push('Patch (exact)');
    return { data: M.sealed(Uint8Array.from(x.data, (y) => y & 0xff)), report: tidy(r) };
  }
  const d = base?.length === PATCH ? Uint8Array.from(base) : initPatch();
  if (c?.name) setNameAt(d, 0, c.name);
  const chain = [];
  const dyn = c?.effects?.dynamics;
  const given = Array.isArray(dyn?.stages) ? dyn.stages : dyn ? [dyn] : [];
  for (const s of given) {
    const type = String(s.type || '').toLowerCase();
    const n = /de-?ess/.test(type) ? 1 : /gate/.test(type) ? 2 : /expand/.test(type) ? 3 : /limit/.test(type) ? 5 : /comp/.test(type) ? 4 : 0;
    if (!n || !allowedAfter(chain).includes(n)) { r.dropped.push(`Dynamics "${s.type || '?'}"`); continue; }
    chain.push(n);
    const got = [];
    for (const [name, key] of Object.entries(STAGES[n][1])) {
      if (Number.isFinite(s[name])) { put(d, key, s[name], TIMES.has(name)); got.push(name); } else if (s[name] === 'Auto' && LISTS[key].texts.includes('Auto')) d[LISTS[key].offset] = LISTS[key].lo + LISTS[key].texts.lastIndexOf('Auto');
    }
    (got.length ? r.approximated : r.dropped).push(got.length ? `${FX[n]}: ${got.join(', ')} to the nearest steps` : `${FX[n]}: no values in the source, its settings stay as they were`);
  }
  if (chain.includes(4) || chain.includes(1)) keepThresholds(d, 0x5b); else if (chain.includes(5)) keepThresholds(d, 0x68);
  if (Number.isFinite(dyn?.makeup)) put(d, 'makeup', dyn.makeup);
  if (Number.isFinite(dyn?.output)) put(d, 'output', dyn.output);
  const mod = c?.effects?.modulation;
  const pan = mod && /pan/i.test(mod.type || '');
  if (pan && allowedAfter(chain).includes(6)) { chain.push(6); if (Number.isFinite(mod.periodMs)) put(d, 'pRate', mod.periodMs, true); r.approximated.push('Pan'); }
  if (chain.length) setOrder(d, chain); else r.dropped.push('No dynamics in the source: the patch keeps its effects');
  for (const k of Object.keys(c?.effects || {})) if (k !== 'dynamics' && !(k === 'modulation' && pan)) r.dropped.push(`Effect ${k}`);
  return { data: fit(d), report: tidy(r) };
}

// ------------------------------------------------------------------ reading and writing
const SECONDS = { 1: 0.6, 2: 2.2, 3: 11, 4: 1, 5: 3.8, 6: 0.6 };
const timeoutOf = (t) => 2500 + SECONDS[t] * 1500;
async function ask(api, t, name) {
  const r = await api.g.client.request(Uint8Array.from(M.request(devOf(api.ctx), t)), {
    match: (_x, raw) => { const y = M.parse(raw); return y?.kind === 'dump' && y.t === t; }, timeout: timeoutOf(t),
  });
  const y = M.parse(r.raw ?? r);
  if (!y.ok) throw new Error(`${name}: the checksum does not match`);
  return y.data;
}
async function readEnvelope(api) {
  let shape = null;
  const r = await api.g.client.request(Uint8Array.from(M.request(devOf(api.ctx), T.env)), {
    match: (_x, raw) => { const y = M.parse(raw); if (y?.kind !== 'dump') return false; if (y.t === T.env && y.ok) shape = y.data; return y.t === T.envName; }, timeout: timeoutOf(T.env),
  });
  const y = M.parse(r.raw ?? r);
  if (!shape || !y.ok) throw new Error('Current envelope: the checksum does not match');
  const d = new Uint8Array(ENVELOPE); d.set(shape); d.set(y.data, SHAPE);
  return d;
}
const same = (a, b, skip = -1) => a.length === b.length && a.every((x, i) => x === b[i] || (skip >= 0 && i % PATCH === skip));
// A long dump's pauses are active sensing bytes inside the SysEx (drawmer-m500-common.js PAD). MIDIMaster's own MIDI
// and Web MIDI on Windows send them where they are. Chrome sends them ahead of the data on macOS (all of them) and on
// Linux (up to 255 bytes early), so there the M500 gets no pause and its bank would be damaged (docs/devices/drawmer-m500.md).
const isLong = (t) => M.LENGTH[t] > 256;
const PAUSES = 'MIDIMaster\'s own MIDI (the desktop app, or Settings, MIDI access: Automatic)';
/** Whether this connection takes the pauses out. native: MIDIMaster's own MIDI is in use (undefined: not known). */
export function losesPauses(native, nav = globalThis.navigator) {
  if (native !== false) return false;
  const os = `${nav?.userAgentData?.platform || ''} ${nav?.platform || ''} ${nav?.userAgent || ''}`;
  return /mac|linux|cros|chrome os/i.test(os) && !/android|windows/i.test(os);
}
const link = ({ native } = {}) => (losesPauses(native) ? { key: 'web', label: 'Web MIDI on this system', can: ['sysex', 'cc', 'nrpn', 'pc', 'notes', 'bend', 'pressure'], note: `Storing patches and envelopes needs ${PAUSES}: Web MIDI leaves out the pauses the M500 needs.` } : null);

/**
 * Change a whole memory area: read it, change it, write it, read it back. Nothing is written when the read fails.
 * change(data) edits the copy in place. Returns what the unit holds now.
 */
export async function rewrite(api, t, name, change, { skip = -1, pause = 600 } = {}) {
  if (isLong(t) && !api.g.demo && losesPauses(api.g.transport?.native)) throw new Error(`Nothing was written: storing needs ${PAUSES}. Web MIDI on this system leaves out the pauses the M500 needs.`);
  const before = await ask(api, t, name);
  const data = Uint8Array.from(before);
  change(data);
  await api.g.client.send(Uint8Array.from(M.dump(devOf(api.ctx), t, data)));
  await wait(pause);
  const after = await ask(api, t, name);
  if (!same(after, data, skip)) {
    throw new Error(same(after, before, skip) ? `${name}: the M500 kept what it had. Is MEMORY PROTECT on?` : `${name}: what the M500 holds now is not what was sent. Read it and check.`);
  }
  return after;
}
const settled = (d) => { const out = Uint8Array.from(d); for (let i = 0; i < out.length; i += PATCH) out.set(M.sealed(out.subarray(i, i + PATCH)), i); return out; };
/** The bank as last read (Edit in the list takes it from here for five minutes). */
const cache = { bank: null, at: 0, envs: null, envsAt: 0 };
const FRESH = 300000;
async function readBank(api, fresh = false) {
  if (!fresh && cache.bank && Date.now() - cache.at < FRESH) return cache.bank;
  cache.bank = await ask(api, T.bank, 'Patches 1-50'); cache.at = Date.now();
  return cache.bank;
}
async function readEnvs(api, fresh = false) {
  if (!fresh && cache.envs && Date.now() - cache.envsAt < FRESH) return cache.envs;
  cache.envs = await ask(api, T.envs, 'Envelopes 1-16'); cache.envsAt = Date.now();
  return cache.envs;
}
const patchIn = (bank, i) => Uint8Array.from(bank.subarray(i * PATCH, i * PATCH + PATCH));
export const envelopeIn = (all, i) => { const d = new Uint8Array(ENVELOPE); d.set(all.subarray(i * SHAPE, i * SHAPE + SHAPE)); d.set(all.subarray(ENVELOPES * SHAPE + i * 11, ENVELOPES * SHAPE + i * 11 + 11), SHAPE); return d; };
const putEnvelope = (all, i, d) => { all.set(d.subarray(0, SHAPE), i * SHAPE); all.set(d.subarray(SHAPE, ENVELOPE), ENVELOPES * SHAPE + i * 11); };

async function busy(api, text, run) {
  api.g.setBusy?.(1, text);
  try { return await run(); } catch (err) { api.g.error?.(err, 'Store'); if (!api.g.error) throw err; return null; } finally { api.g.setBusy?.(0); }
}
/** Write patch d into user patch n (1-50): patches 41-50 travel alone (type 2), the others with the whole bank. */
export async function storePatch(api, n, d) {
  const t = n > 40 ? T.starred : T.bank;
  const first = n > 40 ? 41 : 1;
  const out = await rewrite(api, t, n > 40 ? 'Patches 41-50' : 'Patches 1-50', (all) => { all.set(settled(all)); all.set(M.sealed(d), (n - first) * PATCH); }, { skip: O.check });
  if (t === T.bank) { cache.bank = out; cache.at = Date.now(); } else if (cache.bank) cache.bank.set(out, 40 * PATCH);
  return out;
}

/** Factory patch 51 + i as the M500 plays it: a program change, then its edit memory (the title says it took the change). */
async function readFactory(api, i) {
  needsUnit(api, 'M500', 'its factory patches');
  const f = await ask(api, T.functions, 'Functions');
  if (!f[F(0x6062)]) throw new Error('PATCH CHANGES is off on the M500, so it cannot be asked for a factory patch. Set it to Yes (MIDI key, or the Settings page here) and try again.');
  const side = f[F(0x6004)] & 1, ch = f[F(0x6052 + side)]; // Get reads the channel being edited
  if (ch > 0x10) throw new Error(`CHAN Ch${side + 1} is Off on the M500, so it cannot be asked for a factory patch. Give it a MIDI channel (MIDI key, or the Settings page here) and try again.`);
  await api.g.client.send(Uint8Array.from([0xc0 | (ch < 16 ? ch : chOf(api.ctx)), USER + i]));
  await wait(LOADS.ms);
  const d = await ask(api, T.patch, 'Current patch');
  if (nameOf(d) !== PRESET_NAMES[i]) throw new Error(`The M500 did not load patch ${USER + 1 + i}: it holds "${nameOf(d)}".`);
  return d;
}
/** The time a program change needs before the patch can be read. */
export const LOADS = { ms: 400 };

// ------------------------------------------------------------------ objects
const patch = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: PATCH, cols: 4, notLive: true,
  init: initPatch,
  params, layout: GROUPS.map((group) => ({ group })), groupInfo,
  namesFrom: ['patch'],
  nameField: { length: 10, chars: CHARS, get: nameOf, set: (d, t) => setNameAt(d, 0, t), label: 'Title', help: 'Ten characters; the first is a capital' },
  note: 'Edits stay here until you press Send: the M500 takes whole patches, not single changes. Send puts the patch into the channel being edited on the M500 (heard at once, not stored); Get reads that channel. Store writes it into a user patch 1-50. The M500 may change links, filter use and the De-Ess type to suit the patch in its other channel: Get shows what it plays.',
  fetch: (api) => ask(api, T.patch, 'Current patch'),
  receive: (raw) => { const x = M.parse(raw); return x?.kind === 'dump' && x.t === T.patch && x.ok ? x.data : null; },
  name: nameOf,
  category: () => 'none',
  patchKinds: ['effect'],
  sendAll: { label: 'Send', title: 'Send this patch to the channel being edited on the M500 (heard at once, not stored)', build: (d, ctx) => [M.dump(devOf(ctx), T.patch, M.sealed(d))] },
  actions: [{
    label: 'Store…', title: 'Write this patch into a user patch 1-50 of the M500', needs: ['sysex', 'pauses'],
    run: async (api) => {
      const names = api.g.slotNames?.patch;
      const f = await api.form(`Store "${nameOf(api.data)}"`, [{ key: 'n', label: 'User patch', type: 'select', value: 1, options: range(1, USER).map((n) => ({ value: n, label: `${n} ${names?.get?.(`0:${n - 1}`) ?? ''}`.trim() })) }], 'Store',
        'This replaces that patch. The M500 takes its patches as one block, so the editor reads them, changes this one, writes them back and checks them (about 30 seconds; 41-50 are quicker). If the first read fails, nothing is written.');
      if (!f) return;
      const n = Number(f.n);
      const d = Uint8Array.from(api.data);
      const done = await busy(api, `Storing in patch ${n}`, () => storePatch(api, n, d));
      if (!done) return;
      api.g.setSlotName?.('patch', 0, n - 1, nameOf(d));
      api.toast(`Stored in patch ${n} and checked`, 'good');
    },
  }],
  slots: {
    label: 'Patches', banks: [[0, 'User 1-50'], [1, 'Factory 51-128']],
    count: (bank) => (bank ? FACTORY : USER),
    slotLabel: (bank, i) => String(bank ? USER + 1 + i : i + 1),
    names: (bank) => (bank ? PRESET_NAMES : null),
    note: (bank) => (bank ? 'Edit reads the patch from the unit, which has to be connected. The M500 loads it for that, so store your changes first. It needs PATCH CHANGES on; links can differ with the patch in the other channel. Play sends the program change.' : 'Edit opens a patch here; Play sends its program change (needs PATCH CHANGES on). To write one, use Store… above.'),
    writable: () => false,
    name: nameOf,
    fetch: async (api, bank, i) => (bank ? readFactory(api, i) : patchIn(await readBank(api), i)),
    scanBank: async (api, bank, onName) => { const b = await readBank(api, true); for (let i = 0; i < USER; i++) onName(i, nameOf(patchIn(b, i))); },
    recall: (bank, i, ctx) => [0xc0 | chOf(ctx), bank ? USER + i : i],
  },
  toSyx: (d, ctx) => M.dump(devOf(ctx), T.patch, M.sealed(d)),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = M.parse(raw); if (x?.kind === 'dump' && x.ok && x.t <= T.bank) return x.data.slice(0, PATCH); } return null; },
  toCommon, fromCommon,
};

// ---- recorded gate envelopes
const envName = (d) => nameAt(d, SHAPE);
export function initEnvelope() {
  const d = new Uint8Array(ENVELOPE);
  for (let i = 0; i < SHAPE; i++) d[i] = Math.round(0xb4 * (1 - i / 127));
  setNameAt(d, SHAPE, 'Envelope'); d[SHAPE + 10] = 0x13;
  return d;
}
const SVG = 'http://www.w3.org/2000/svg';
function drawEnvelope({ data }) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 512 130'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'The recorded envelope');
  svg.setAttribute('style', 'width:100%;max-width:720px;height:auto;display:block');
  const line = document.createElementNS(SVG, 'polyline');
  line.setAttribute('points', Array.from(data.subarray(0, SHAPE), (v, i) => `${i * 4 + 2},${129 - v / 2}`).join(' '));
  line.setAttribute('fill', 'none'); line.setAttribute('stroke', 'currentColor'); line.setAttribute('stroke-width', '2');
  svg.append(line);
  return h('div', svg);
}
function envToCommon(d) {
  return { model: 1, kind: 'gate-envelope', name: envName(d), extra: { family: FAMILY, model: 'M500', data: Array.from(d.slice(0, ENVELOPE)), match: hashBytes(d.slice(0, ENVELOPE)) } };
}
function envFromCommon(c, base) {
  const r = emptyReport();
  const x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === ENVELOPE) { r.mapped.push('Envelope (exact)'); return { data: Uint8Array.from(x.data, (y) => y & 0xff), report: tidy(r) }; }
  const d = base?.length === ENVELOPE ? Uint8Array.from(base) : initEnvelope();
  if (c?.name) setNameAt(d, SHAPE, c.name);
  r.dropped.push('Only an M500 envelope can be read here: the levels stay as they were');
  return { data: d, report: tidy(r) };
}
const envelope = {
  key: 'envelope', page: 'Envelope', icon: '∿', label: 'Envelope', size: ENVELOPE, cols: 8, notLive: true,
  init: initEnvelope,
  params: [
    { key: 'rate', label: 'RATE', group: 'Envelope', offset: SHAPE + 10, control: 'list', options: optionsOf('recRate'), help: 'How long it took to record; a patch starts with this rate when it picks the envelope' },
    ...range(0, SHAPE - 1).map((i) => ({ key: `l${i + 1}`, label: String(i + 1), group: `Levels ${i - (i % 16) + 1}-${i - (i % 16) + 16}`, offset: i, min: 0, max: 255, input: 'number', help: `Level ${i + 1} of 128, 0-255 (the M500 does not show the levels as numbers)` })),
  ],
  groupInfo: { Envelope: { draw: drawEnvelope, envelope: false } },
  nameField: { length: 10, chars: CHARS, get: envName, set: (d, t) => setNameAt(d, SHAPE, t), label: 'Title', help: 'Ten characters; the first is a capital' },
  note: 'A recorded gate envelope: 128 levels. Get reads the one last picked on the M500. Store writes this one into envelope 1-16; edits stay here until then.',
  fetch: readEnvelope,
  category: () => 'none',
  patchKinds: ['gate-envelope'],
  toCommon: envToCommon, fromCommon: envFromCommon,
  receive: (raw, data) => {
    const x = M.parse(raw);
    if (x?.kind !== 'dump' || !x.ok || (x.t !== T.env && x.t !== T.envName)) return null;
    const d = Uint8Array.from(data); d.set(x.data, x.t === T.env ? 0 : SHAPE); return d;
  },
  name: envName,
  actions: [{
    label: 'Store…', title: 'Write this envelope into envelope 1-16 of the M500', needs: ['sysex', 'pauses'],
    run: async (api) => {
      const names = api.g.slotNames?.envelope;
      const f = await api.form(`Store "${envName(api.data)}"`, [{ key: 'n', label: 'Envelope', type: 'select', value: 1, options: range(1, ENVELOPES).map((n) => ({ value: n, label: `${n} ${names?.get?.(`0:${n - 1}`) ?? ''}`.trim() })) }], 'Store',
        'This replaces that envelope. The editor reads the 16 envelopes, changes this one, writes them back and checks them (about 12 seconds). If the first read fails, nothing is written.');
      if (!f) return;
      const n = Number(f.n);
      const d = Uint8Array.from(api.data);
      const done = await busy(api, `Storing in envelope ${n}`, () => rewrite(api, T.envs, 'Envelopes 1-16', (all) => putEnvelope(all, n - 1, d)));
      if (!done) return;
      cache.envs = done; cache.envsAt = Date.now();
      api.g.setSlotName?.('envelope', 0, n - 1, envName(d));
      api.toast(`Stored in envelope ${n} and checked`, 'good');
    },
  }],
  slots: {
    label: 'Envelopes', banks: [[0, 'Envelopes 1-16']], count: ENVELOPES, slotLabel: (_b, i) => String(i + 1), writable: () => false, name: envName,
    fetch: async (api, _b, i) => envelopeIn(await readEnvs(api), i),
    scanBank: async (api, _b, onName) => { const a = await readEnvs(api, true); for (let i = 0; i < ENVELOPES; i++) onName(i, envName(envelopeIn(a, i))); },
  },
  toSyx: (d, ctx) => [M.dump(devOf(ctx), T.env, d.subarray(0, SHAPE)), M.dump(devOf(ctx), T.envName, d.subarray(SHAPE, ENVELOPE))].flat(),
  fromSyx: (msgs) => {
    let d = null;
    for (const raw of msgs) {
      const x = M.parse(raw);
      if (x?.kind !== 'dump' || !x.ok) continue;
      if (x.t === T.envs) return envelopeIn(x.data, 0);
      if (x.t === T.env) { d = d || initEnvelope(); d.set(x.data); } else if (x.t === T.envName) { d = d || initEnvelope(); d.set(x.data, SHAPE); }
    }
    return d;
  },
};

// ---- the functions (settings)
const S = (key, label, group, x = {}) => ({ key, label, group, offset: F(LISTS[key].offset), options: optionsOf(key), control: 'list', ...x });
const OWN = 'Set on the M500 only: it applies this setting on its own page';
const sysParams = [
  { ...S('channel', 'CHAN Ch1', 'MIDI'), key: 'channel1', offset: F(0x6052), help: 'The MIDI channel of audio channel 1' },
  { ...S('channel', 'CHAN Ch2', 'MIDI'), key: 'channel2', offset: F(0x6053), help: 'The MIDI channel of audio channel 2' },
  S('patchChanges', 'PATCH CHANGES', 'MIDI', { help: 'Take and send program changes' }),
  S('masterVolume', 'MASTER VOL Rx', 'MIDI', { help: 'Control change 7 sets the output level' }),
  S('trigMode', 'TRIG MODE', 'MIDI', { help: 'Mono or Poly' }),
  S('fadeSwitch', 'FADE SWTCH', 'MIDI', { help: 'The controller (or Start / Stop) that starts a fade', dynamic: (d) => { const v = d[F(0x605e)]; return v > 0x60 ? { options: [...optionsOf('fadeSwitch'), [v, 'Start/Stop']] } : {}; }, after: (d, v) => { d[F(0x605f)] = v > 0x5f ? 0x80 : v; } }), // the unit keeps the working copy beside it (9857)
  S('mode', 'M500 MODE', 'MIDI', { help: 'Master sends its panel keys, Slave takes them (control changes 69-94)' }),
  S('device', 'DEVICE', 'MIDI', { readOnly: true, help: 'The SysEx device number. Set it on the M500 (MIDI page) and in this editor\'s connection' }),
  S('protect', 'MEMORY PROTECT', 'Memory', { help: 'On: the M500 refuses patches sent to 1-50' }),
  S('recRate', 'RATE', 'Record envelope'), S('recThresh', 'THRSH', 'Record envelope'), S('recTrigger', 'TRIGGER', 'Record envelope'),
  S('contrast', 'LCD contrast', 'Misc', { readOnly: true, help: OWN }), S('sysLevel', 'SysLEVEL', 'Misc', { readOnly: true, help: OWN }),
];
const WRITES = [...new Set([...sysParams.filter((p) => !p.readOnly).map((p) => p.offset), F(0x605f)])];
export const initSystem = () => Uint8Array.from(fromBase64(FUNCTIONS));
const system = {
  key: 'system', page: 'Settings', icon: '⚙', label: 'Settings', size: 128, cols: 4, notLive: true,
  init: initSystem,
  params: sysParams,
  note: 'Changes stay here until you press Write settings. It reads the M500\'s functions first, changes only what this page sets, writes them back and checks them.',
  fetch: (api) => ask(api, T.functions, 'Functions'),
  receive: (raw) => { const x = M.parse(raw); return x?.kind === 'dump' && x.t === T.functions && x.ok ? x.data : null; },
  actions: [{
    label: 'Write settings', title: 'Write these settings into the M500', needs: 'sysex',
    disabled: (g) => (g.loadedKeys?.has?.('system') === false ? 'Get the settings first' : null),
    run: async (api) => {
      const d = Uint8Array.from(api.data);
      const done = await busy(api, 'Writing the settings', () => writeSettings(api, d));
      if (!done) return;
      api.setData(done);
      api.toast('Settings written and checked', 'good');
    },
  }],
  toSyx: (d, ctx) => M.dump(devOf(ctx), T.functions, d),
  fromSyx: (msgs) => { for (const raw of msgs) { const x = M.parse(raw); if (x?.kind === 'dump' && x.ok && x.t === T.functions) return x.data; } return null; },
};
/** Only this page's bytes change; the rest of the block is the unit's running state, sent back as just read. */
export async function writeSettings(api, d) {
  const before = await ask(api, T.functions, 'Functions');
  const data = Uint8Array.from(before);
  for (const o of WRITES) data[o] = d[o];
  await api.g.client.send(Uint8Array.from(M.dump(devOf(api.ctx), T.functions, data)));
  await wait(400);
  const after = await ask(api, T.functions, 'Functions');
  if (WRITES.some((o) => after[o] !== data[o])) throw new Error('Settings: what the M500 holds now is not what was sent.');
  return after;
}

// ------------------------------------------------------------------ demo mode: the unit as its firmware acts
/** Made-up patches under the factory titles: the template with a chain of effects, some values moved. */
export function demoPreset(i) {
  const d = setNameAt(Uint8Array.from(template), 0, PRESET_NAMES[i]);
  const chain = [1 + (i % 7)];
  for (let k = 0; k < i % 4; k++) { const next = allowedAfter(chain); if (next.length) chain.push(next[(i + k) % next.length]); }
  setOrder(d, chain);
  for (const p of params) if (chain.some((x) => FX[x] === p.group) && !p.dynamic?.(d, {}).hidden) { const v = readParam(d, p), at = p.options.findIndex(([x]) => x === v); if (at >= 0) writeParam(d, p, p.options[varied(at, p.options.length - 1, i + p.offset)][0]); }
  keepThresholds(d, 0x5b);
  d[0x0a] = 0;
  setNameAt(d, 0, PRESET_NAMES[i]);
  return M.sealed(d);
}
export function simulate(o = {}) {
  const st = { bank: new Uint8Array(USER * PATCH), current: demoPreset(0), envs: new Uint8Array(M.LENGTH[T.envs]), env: 0, functions: initSystem() };
  st.functions[F(0x6061)] = o.deviceId ?? 0;
  st.functions[F(0x6062)] = 1; // PATCH CHANGES, off on a fresh unit
  for (let i = 0; i < USER; i++) st.bank.set(fit(setNameAt(Uint8Array.from(template), 0, `Patch # ${String(i + 1).padStart(2, '0')}`)), i * PATCH);
  for (let i = 0; i < ENVELOPES; i++) { const e = initEnvelope(); setNameAt(e, SHAPE, `Env ${i + 1}`); putEnvelope(st.envs, i, e); }
  const send = (t) => {
    const e = envelopeIn(st.envs, st.env);
    const data = { 1: st.current, 2: st.bank.subarray(40 * PATCH), 3: st.bank, 4: e.subarray(0, SHAPE), 5: st.envs, 6: st.functions, 8: e.subarray(SHAPE) }[t];
    return M.dump(st.functions[F(0x6061)], t, data, { pad: 0 });
  };
  return {
    state: st,
    handle(b) {
      if ((b[0] & 0xf0) === 0xc0) {
        const mine = [0x6052, 0x6053].some((a) => { const c = st.functions[F(a)]; return c === 0x10 || c === (b[0] & 15); });
        if (mine && st.functions[F(0x6062)]) { const n = b[1] + 1; st.current = n <= USER ? patchIn(st.bank, n - 1) : demoPreset(n - USER - 1); }
        return [];
      }
      const x = M.parse(b);
      const own = st.functions[F(0x6061)];
      if (!x || own === 0x80 || (own !== 0x7f && x.dev !== own)) return [];
      if (x.kind === 'request') return x.t === 7 ? [6, 5, 3, 1].map(send) : x.t === 4 ? [send(4), send(8)] : [send(x.t)];
      if (!x.ok) return [];
      const locked = st.functions[F(0x601f)] !== 0;
      if (x.t === 1) st.current = Uint8Array.from(x.data);
      else if (x.t === 2 && !locked) st.bank.set(settled(x.data), 40 * PATCH);
      else if (x.t === 3 && !locked) st.bank = settled(x.data);
      else if (x.t === 4) st.envs.set(x.data, st.env * SHAPE);
      else if (x.t === 5) st.envs = Uint8Array.from(x.data);
      else if (x.t === 6) st.functions = Uint8Array.from(x.data);
      else if (x.t === 8) st.envs.set(x.data, ENVELOPES * SHAPE + st.env * 11);
      return [];
    },
  };
}

// ------------------------------------------------------------------ messages by name, files
const WHAT = { 1: 'current patch', 2: 'patches 41-50', 3: 'patches 1-50', 4: 'current envelope', 5: 'envelopes 1-16', 6: 'functions', 7: 'everything', 8: 'current envelope\'s title' };
function describe(raw) {
  const x = M.parse(raw);
  if (!x) return null;
  if (x.kind === 'request') return `M500 request ${WHAT[x.t]}`;
  const name = x.t === T.patch ? `: ${nameOf(x.data)}` : x.t === T.envName ? `: ${nameAt(x.data, 0)}` : '';
  return `M500 ${WHAT[x.t]}${name}${x.ok ? '' : ', bad checksum'}`;
}
function libraryItems(msgs, ctx) {
  const items = [];
  const add = (label, name, object, data, out) => items.push({ key: String(items.length), label, name, object, data, msgs: out.map((m) => Uint8Array.from(m)) });
  let shape = null;
  for (const raw of msgs) {
    const x = M.parse(raw);
    if (x?.kind !== 'dump' || !x.ok) continue;
    const one = (d) => [M.dump(devOf(ctx), T.patch, M.sealed(d))];
    if (x.t === T.patch) add('Patch', nameOf(x.data), 'patch', x.data, [raw]);
    else if (x.t === T.bank || x.t === T.starred) for (let i = 0; i < x.data.length / PATCH; i++) { const d = patchIn(x.data, i); add(`Patch ${i + (x.t === T.bank ? 1 : 41)}`, nameOf(d), 'patch', d, one(d)); }
    else if (x.t === T.env) shape = x.data;
    else if (x.t === T.envName && shape) { const d = new Uint8Array(ENVELOPE); d.set(shape); d.set(x.data, SHAPE); add('Envelope', envName(d), 'envelope', d, [M.dump(devOf(ctx), T.env, shape), M.dump(devOf(ctx), T.envName, x.data)]); shape = null; }
    else if (x.t === T.envs) for (let i = 0; i < ENVELOPES; i++) { const d = envelopeIn(x.data, i); add(`Envelope ${i + 1}`, envName(d), 'envelope', d, [M.dump(devOf(ctx), T.env, d.subarray(0, SHAPE)), M.dump(devOf(ctx), T.envName, d.subarray(SHAPE))]); }
    else if (x.t === T.functions) add('Settings', '', 'system', x.data, [raw]);
  }
  return items;
}
/** A saved long dump goes back with the pauses the unit needs between its blocks (drawmer-m500-common.js PAD), and
 *  with the device number set here. */
function rewriteOnSend(bytes, ctx) {
  const x = M.parse(bytes);
  if (x?.kind !== 'dump' || !x.ok) return null;
  return [Uint8Array.from(M.dump(devOf(ctx), x.t, x.t <= T.bank ? settled(x.data) : x.data))];
}
/** Long dumps are not sent where the pauses would be lost. */
const skipOnSend = (bytes, ctx) => (isLong(M.parse(bytes)?.t) && ctx?.link?.key === 'web' ? 'bank dumps: Web MIDI on this system leaves out the pauses the M500 needs' : null);
function sendQuestion(msgs) {
  const kinds = new Set(msgs.map((m) => M.parse(m)).filter((x) => x?.kind === 'dump').map((x) => x.t));
  const all = [[T.bank, 'all 50 user patches'], [T.starred, 'patches 41-50'], [T.envs, 'all 16 envelopes'], [T.env, 'the current envelope'], [T.functions, 'all settings']].filter(([t]) => kinds.has(t)).map(([, n]) => n);
  if (!all.length) return null;
  return { title: 'Send to the M500', text: `This replaces ${all.join(', ')} in the M500.`, more: 'Turn MEMORY PROTECT off first (PATCH key, last page): with it on the M500 refuses patches.', ok: 'Send' };
}
/** A message's time on the wire and the time the unit then needs before it takes the next. */
const gapAfter = (bytes) => { const x = bytes[0] === 0xf0 ? M.parse(bytes) : null; return x?.kind === 'dump' ? bytes.length * 0.32 + 400 : (bytes[0] & 0xf0) === 0xc0 ? 300 : 0; };

const step = (t, label, group, entry, expect = 1) => ({
  label, group, entry, bytes: (ctx) => M.request(devOf(ctx), t), expect, timeout: timeoutOf(t), seconds: SECONDS[t], gap: 500,
  accept: (raw) => { const x = M.parse(raw); return x?.kind === 'dump' && (x.t === t || (t === T.env && x.t === T.envName)); },
});

export default {
  coverage: `Edits the M500's patches (De-Ess, Gate with recorded envelopes, Expand, Comp, Limit, Pan, Fade, filter, links, MIDI triggers), its 16 recorded envelopes and its settings, with the names and values its display shows. Edits are made here and sent as whole patches. Validated in an emulator of its OS (v${FIRMWARE.version}), not on hardware.`,
  unitSetup: [
    { name: 'DEVICE', value: 'Ch 1 (or Omni), not Off', where: 'MIDI key, last page', need: 'everything this editor reads and sends.', more: 'With another number, set the SysEx device ID here to that number minus 1.', required: true },
    { name: 'MEMORY PROTECT', value: 'Off', where: 'PATCH key, last page', need: 'storing patches 1-50.' },
    { name: 'PATCH CHANGES', value: 'Yes', where: 'MIDI key, the PATCH CHANGES page', need: 'Play in the patch list, and reading factory patches.' },
  ],
  sysex: { manufacturer: [M.DRAWMER], deviceIdDefault: 0 },
  minGap: 60,
  gapAfter,
  requests: [T.patch, T.starred, T.bank, T.env, T.envs, T.functions].map((t) => ({ label: WHAT[t][0].toUpperCase() + WHAT[t].slice(1), bytes: (ctx) => M.request(devOf(ctx), t), timeout: timeoutOf(t) })),
  fullDump: [
    step(T.bank, 'Patches 1-50', 'the 50 user patches', 'Patches 1-50'),
    step(T.patch, 'Current patch', 'the current patch', 'Current patch'),
    step(T.envs, 'Envelopes 1-16', 'the 16 recorded envelopes', 'Envelopes 1-16'),
    step(T.functions, 'Settings', 'the settings', 'Settings'),
  ],
  isOwn: (raw) => !!M.parse(raw),
  recognise: (raw) => { const x = M.parse(raw); return x?.kind === 'dump' && x.ok; },
  describe, libraryItems, rewriteOnSend, skipOnSend, sendQuestion, simulate,
  link, linkNeeds: { pauses: PAUSES },
  objects: [patch, envelope, system],
  midiNotes: [
    'There is no message for a single parameter. Dumps: F0 32 dd 0t length data checksum F7; a request is F0 32 dd 4t F7 (dd: DEVICE - 1; Omni takes any).',
    't: 1 current patch (128 bytes), 2 patches 41-50, 3 patches 1-50, 4 current envelope (then 8, its title and rate), 5 the 16 envelopes, 6 functions, 7 everything (sent as 6, 5, 3, 1).',
    'Length (high, low) and every data byte are two MIDI bytes: bit 7 as 0 / 1, then bits 0-6. After each 256 bytes, and at the end, a checksum: the negated sum of the block.',
    'The M500 stores each 256-byte block while it receives and loses bytes sent meanwhile. The editor sends 160 active sensing bytes (FE) after each block of a long dump, which the M500 ignores. MIDIMaster\'s own MIDI, and Web MIDI on Windows, keep them in place; Web MIDI on macOS and Linux does not, so storing is off there.',
    'Program change n plays patch n + 1 (1-50 user, 51-128 factory) on the channel with that MIDI channel, with PATCH CHANGES on. Notes inside the split trigger the gate and pan; control change 7 is the master volume, 64 the sustain pedal, 123 all notes off, 65-95 the fade switch.',
    'M500 MODE Slave takes control changes 69-94 (value 127) as the panel keys and 6, 96, 97 as the wheel; Master sends them.',
  ],
};

export const _test = { patch, envelope, system, params, sysParams, toCommon, fromCommon, gapAfter, cache, WRITES, O };
