// Moog Muse: patches of system 1.4, both timbres, the global LFOs and envelopes, the mod map, the delay and the arpeggiator. From
// the system itself: read, checked with the maker's own patch files, and run in an emulator (no unit). Sequences, chains and chord
// maps: moog-muse-seq.js. Notes: docs/devices/moog-muse.md.
//
// The Muse takes no SysEx: it gives and takes a patch only as a file (.mmp) of its disk. Over MIDI: 95 of the settings by CC,
// the choice of a patch by CC 32 and a program change. Nothing can be read, and nothing here writes to its memory.

import { downloadBlob, pickFiles, safeFileName } from '../../core/ui/dom.js';
import { range, LISTS, KNOBS, knobValue, knobPlace, controlValue, controlPlace, ROWS, ROW, TIMBRE, NAME, NAME_AT, SIZE_ALL, PANEL_CC, DEFAULTS, divisionText, clockText, lfoHz, hzPlace, placeHz, lowUnder, HIGH_MIN, hzText } from './moog-muse-data.js';
import { museTranslator } from './moog-muse-translate.js';
import { sequenceObj, chainObj, mapObj, seqFiles } from './moog-muse-seq.js';

const N = 'Muse', VERSION = 14, OLDEST = 9, BANKS = 16, PATCHES = 16;
const two = (i) => String(i).padStart(2, '0'), clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ------------------------------------------------------------------ the data of a patch: timbre A, timbre B, the shared settings, the name
const unit = { timbre: 0 };
const place = (r, t) => r.at + (r.both ? t * TIMBRE : 0);
const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
const isKnob = (r) => r.kind in KNOBS;
/** A value as the file has it: a number, for a list its index, a switch 0 or 1, the rests of the arpeggiator a BigInt. */
export function read(d, r, t = 0) { const at = place(r, t); return isKnob(r) ? view(d).getFloat32(at, true) : r.kind === 'steps' ? view(d).getBigInt64(at, true) : d[at]; }
export function write(d, r, v, t = 0) { const at = place(r, t); if (isKnob(r)) view(d).setFloat32(at, v, true); else if (r.kind === 'steps') view(d).setBigInt64(at, v, true); else d[at] = v; }
const get = (d, key) => read(d, ROW[key]), put = (d, key, v) => write(d, ROW[key], v);

const NAME_CHARS = ` abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789;=@!#$%&'()+,-]^_\`{}~`;
export const patchName = (d) => String.fromCharCode(...d.subarray(NAME_AT, NAME_AT + NAME)).replace(/\0.*$/s, '').trimEnd();
export const putName = (d, t) => { const o = Uint8Array.from(d), s = [...String(t)].filter((c) => NAME_CHARS.includes(c)).join('').slice(0, NAME); for (const i of range(NAME)) o[NAME_AT + i] = i < s.length ? s.charCodeAt(i) : 0; return o; };
export function initPatch() {
  const d = new Uint8Array(SIZE_ALL);
  for (const [key, v] of Object.entries(DEFAULTS)) for (const t of ROW[key].both ? [0, 1] : [0]) write(d, ROW[key], ROW[key].kind === 'l' ? LISTS[ROW[key].arg[0]].findIndex((x) => x.file === v) : v, t);
  for (const r of ROWS) if (r.kind === 'l' && r.arg[0] === 'velocity') for (const t of [0, 1]) write(d, r, 1, r.both ? t : 0);
  return d;
}

// ------------------------------------------------------------------ the patch file
const number = (v) => { const s = v.toFixed(6).replace(/0+$/, ''); return s.endsWith('.') ? `${s}0` : s; };
const textOf = (r, v) => (r.kind === 'b' ? (v ? 'true' : 'false') : r.kind === 'l' ? `"${LISTS[r.arg[0]][v]?.file ?? LISTS[r.arg[0]][0].file}"` : r.kind === 'i' ? String(v) : r.kind === 'steps' ? `${v}L` : number(v));
/** The file of a patch, as the system writes it. */
export const patchFile = (d) => new TextEncoder().encode(`Version = ${VERSION};\n${ROWS.map((r) => `${r.key} : \n{\n  ${r.both ? `timbreValues = [ ${textOf(r, read(d, r, 0))}, ${textOf(r, read(d, r, 1))} ]` : `value = ${textOf(r, read(d, r))}`};\n};\n`).join('')}`);
function valueOf(r, s) {
  if (r.kind === 'b') return /^true$/i.test(s) ? 1 : /^false$/i.test(s) ? 0 : null;
  if (r.kind === 'l') { const i = LISTS[r.arg[0]].findIndex((x) => `"${x.file}"` === s); return i < 0 ? null : i; }
  if (r.kind === 'steps') return /^-?\d+L*$/.test(s) ? BigInt.asIntN(64, BigInt(s.replace(/L+$/, ''))) : null;
  const v = Number(s);
  return s === '' || !Number.isFinite(v) ? null : r.kind === 'i' ? (Number.isInteger(v) && v >= 0 && v < 256 ? v : null) : v;
}
/** {version, data, missing: [key]} of a .mmp file, or null when it is none. Throws with a text for a file that cannot be used. */
export function readPatchFile(bytes, name = '') {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 64)), ver = /^\s*Version\s*[=:]\s*(\d+)\s*;/.exec(head);
  if (!ver || bytes.length > 1 << 18) return null;
  const text = new TextDecoder('utf-8').decode(bytes), found = new Map();
  for (const m of text.matchAll(/([A-Za-z]\w*)\s*[:=]\s*\{\s*(value|timbreValues)\s*[=:]\s*(\[[^\]]*\]|"[^"]*"|[^;{}]*?)\s*;?\s*\}/g)) found.set(m[1], m[3]);
  if (!found.has('filter1Cutoff') || !found.has('timbreVolume')) return null;
  const version = Number(ver[1]);
  if (version > VERSION) throw new Error(`This patch comes from a newer system (file version ${version}). The editor knows version ${VERSION}, system 1.4.`);
  if (version < OLDEST) throw new Error(`This patch comes from an old system (file version ${version}). Load it on the ${N}, save it there, then open the new file.`);
  let d = initPatch(); const missing = [];
  for (const r of ROWS) {
    const s = found.get(r.key);
    if (s === undefined) { missing.push(r.key); continue; }
    const parts = r.both ? s.replace(/^\[|\]$/g, '').split(',').map((x) => x.trim()) : [s.trim()], vs = parts.map((x) => valueOf(r, x));
    if (vs.length !== (r.both ? 2 : 1) || vs.includes(null)) throw new Error(`The value of ${r.key} in this file is not one that the ${N} knows.`);
    vs.forEach((v, t) => write(d, r, v, t));
  }
  if (missing.length && version === VERSION && missing.length > 40) return null;
  d = putName(d, name.replace(/^.*[\\/]/, '').replace(/\.mmp$/i, ''));
  return { version, data: d, missing };
}

// ------------------------------------------------------------------ CC messages
const base = (ctx) => (ctx?.channel ?? 0) & 15;
/** Timbre A listens on the channel of the editor, timbre B on the next one (the box "Set on the unit" says so). */
const channelOf = (ctx, r, t) => (r.both && t === 1 ? (base(ctx) + 1) & 15 : base(ctx));
/** The CC value 0..127 for a value of the patch, and back as the unit reads it. */
export function toCC(r, v) {
  if (r.kind === 'b') return v ? 127 : 0;
  if (r.kind === 'l') { const n = LISTS[r.arg[0]].length, lo = Math.ceil((127 * v) / n), hi = v === n - 1 ? 127 : Math.ceil((127 * (v + 1)) / n) - 1; return (lo + hi) >> 1; }
  const [lo, hi] = KNOBS[r.kind];
  return v <= lo ? 0 : v >= hi ? 127 : Math.round(127 * knobPlace(r.kind, v));
}
export function fromCC(r, c) {
  if (r.kind === 'b') return c >= 64 ? 1 : 0;
  if (r.kind === 'l') { const n = LISTS[r.arg[0]].length; return Math.min(n - 1, Math.floor((n * c) / 127)); }
  return knobValue(r.kind, c / 127);
}
const message = (r, d, ctx, t = unit.timbre) => [0xb0 | channelOf(ctx, r, t), r.cc, toCC(r, read(d, r, r.both ? t : 0))];
const WITH_CC = ROWS.filter((r) => r.cc !== null), BY_CC = new Map(WITH_CC.map((r) => [r.cc, r]));
/** All that MIDI can carry. What goes to the timbre that the panel shows is sent for the timbre that the editor shows. */
const allMsgs = (d, ctx) => [0, 1].flatMap((t) => WITH_CC.filter((r) => (r.both ? !PANEL_CC.has(r.cc) || t === unit.timbre : t === 0)).map((r) => message(r, d, ctx, t)));

// ------------------------------------------------------------------ parameters
const FILE_ONLY = 'Only in the patch file: MIDI does not carry it';
const SECTION = { 'Oscillator 1': 'osc', 'Oscillator 2': 'osc', 'Sync and FM': 'osc', 'Modulation oscillator': 'osc', Mixer: 'osc', 'Filter 1': 'filter', 'Filter 2': 'filter', 'Both filters': 'filter', 'Filter envelope': 'env', 'VCA envelope': 'env', VCA: 'env', 'LFO 1': 'lfo', 'LFO 2': 'lfo', 'Pitch LFO': 'lfo', 'Mod map': 'mod', Voices: 'voice', Controllers: 'voice', Timbres: 'voice', 'Global LFO 1': 'global', 'Global LFO 2': 'global', 'Global envelope 1': 'global', 'Global envelope 2': 'global', 'Global random': 'global', Delay: 'delay', 'Delay character': 'delay', 'Delay filters and outputs': 'delay', Output: 'delay', Arpeggiator: 'arp', 'Arpeggio directions': 'arp', Rhythm: 'arp' };
const trim = (x, n = 1) => String(Number(x.toFixed(n))), sign = (s) => (s[0] === '-' || Number(s) === 0 ? s : `+${s}`), NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const percent = (v) => `${trim(100 * v)}%`, both = (v) => `${sign(trim(100 * v))}%`;
// the texts of the display; x: the place of the knob 0..1, v: the value in the file
const SHOW = {
  pct: percent, amount: percent, modAmount: percent, bi: (v) => sign(trim(100 * v)), biAmount: both, filterAmount: both, bipct: (_v, x) => both(2 * x - 1), feedback: percent,
  pan: (_v, x) => { const p = Math.round((x * 100 - 50) * 2); return p ? `${Math.abs(p)}${p < 0 ? 'L' : 'R'}` : 'Centre'; },
  curve: (v) => { const p = Math.round(100 * Math.abs(v)); return p ? `${p}% ${v < 0 ? 'logarithmic' : 'exponential'}` : 'Linear'; },
  attack: (v) => `${v.toFixed(v < 1 ? 3 : 2)} s`, fall: (v) => `${v.toFixed(v < 1 ? 3 : 2)} s`, pitch: (v) => sign(v.toFixed(2)), cutoff: (_v, x) => hzText(440 * 2 ** ((x * 119.58942 - 53.51318) / 12)),
  hz: (v) => hzText(v), hpf: (v) => `${Math.round(v)} Hz`, lpf: (v) => hzText(v), diffusion: (v) => (v < 1000 ? `${Math.round(v)} ms` : `${(v / 1000).toFixed(2)} s`), lowCut: (_v, x) => hzText(20 + 19980 * x), delay: (v) => `${Math.round(1000 * v)} ms`, swing: percent, gate: percent,
};
const numbers = (s) => { const m = /[-+]?\d+(?:[.,]\d+)?/.exec(String(s)); return m ? Number(m[0].replace(',', '.')) : null; };
/** What a typed text means, as a value of the file; the kinds without an entry read their percentage. */
const TYPED = {
  pan: (n, s) => (/l/i.test(s) ? 0.5 - n / 200 : 0.5 + n / 200), curve: (n, s) => (/log/i.test(s) ? -Math.abs(n) : n) / 100, attack: (n, s) => (/ms/i.test(s) ? n / 1000 : n), fall: (n, s) => (/ms/i.test(s) ? n / 1000 : n), pitch: (n) => n, delay: (n, s) => (/\ds|\d s/i.test(s) ? n : n / 1000), diffusion: (n, s) => (/ms/i.test(s) || n > 12 ? n : n * 1000),
  bipct: (n) => (n + 100) / 200, cutoff: (n, s) => ((12 * Math.log2((/k/i.test(s) ? n * 1000 : n) / 440) + 53.51318) / 119.58942), hz: (n, s) => (/k/i.test(s) ? n * 1000 : n), hpf: (n) => n, lpf: (n, s) => (/k/i.test(s) || n < 12 ? n * 1000 : n), lowCut: (n, s) => 0.4 + (0.6 * ((/k/i.test(s) ? n * 1000 : n) - 20)) / 19980, 
};
const dependent = (r) => { // the text of a value that depends on other settings
  const p = r.key.replace(/Rate$/, '');
  if (r.kind === 'rate') return (d, x) => (cur(d, `${p}Sync`) ? divisionText('lfo', cur(d, `${p}SyncType`), x) : hzText(lfoHz(x, cur(d, `${p}RateLowLimit`), cur(d, `${p}RateHighLimit`))));
  if (r.kind === 'hz') return (d, _x, v) => hzText(hzPlace(cur(d, r.key)).toFixed(0) === hzPlace(v).toFixed(0) ? cur(d, r.key) : v); // the file holds any Hz, the control 1000 places
  if (r.kind === 'delay') return (d, x, v) => (cur(d, 'delaySync') ? divisionText('arp', cur(d, 'delaySyncType'), x) : SHOW.delay(v));
  if (r.kind === 'divide') return (d, x) => clockText(cur(d, 'arpClockDivType'), x);
  if (r.key === 'oscillator2Pitch') return (d, x, v) => (cur(d, 'oscillatorsSync') ? sign((v * 13 / 7).toFixed(2)) : SHOW.pitch(v));
  return null;
};
const cur = (d, key) => read(d, ROW[key], ROW[key].both ? unit.timbre : 0), set = (d, key, v) => write(d, ROW[key], v, ROW[key].both ? unit.timbre : 0);
const nth = (list, files) => new Set(files.map((f) => LISTS[list].findIndex((x) => x.file === f)));
/** Sources that each voice has for itself. The unit takes them off a slot whose destination is there once for all voices. */
const VOICED = nth('source', ['lfo1Uni', 'lfo1Bi', 'lfo2Uni', 'lfo2Bi', 'pitchLfoUni', 'pitchLfoBi', 'randomTrigUni', 'randomTrigBi', 'filterEnv', 'vcaEnv']);
const ONCE = new Set(LISTS.dest.map((x, i) => (/^(cvOut|gLfo|gEnv|delay)/.test(x.file) ? i : -1)).filter((i) => i >= 0));
/** Functions that join the source and the controller: they work on the destination, all others never do. */
const JOIN = nth('fn', ['max', 'min', 'sum', 'diff', 'multiply']), ON_DEST = LISTS.fnDest.findIndex((x) => x.file === 'dest');
const LFOS = ['gLfo1', 'gLfo2', 'pitchLfo', 'lfo1', 'lfo2'], SLOTS = range(16, 1).map(two);
/** What the unit itself puts right in a patch when it plays it (seen in its own program). Changes d. */
export function settle(d) {
  for (const t of [0, 1]) {
    const g = (k) => read(d, ROW[k], ROW[k].both ? t : 0), s = (k, v) => { if (g(k) !== v) write(d, ROW[k], v, ROW[k].both ? t : 0); };
    if (Math.abs(g('vcaEnvelopeAmount') + g('vcaOffset') - 1) > 2e-6) s('vcaEnvelopeAmount', 1 - g('vcaOffset'));
    for (const p of LFOS) { const high = Math.max(HIGH_MIN, g(`${p}RateHighLimit`)); s(`${p}RateHighLimit`, high); if (hzPlace(g(`${p}RateLowLimit`)) > hzPlace(high) - 4.99) s(`${p}RateLowLimit`, lowUnder(high)); }
    for (const n of SLOTS) {
      const depth = g(`modMapFunctionDepth${n}`), amount = g(`modMapControllerAmount${n}`), fit = clamp(amount, Math.max(-1, -1 - Math.min(0, depth)), Math.min(1, 1 - Math.max(0, depth)));
      if (Math.abs(fit - amount) > 2e-6) s(`modMapControllerAmount${n}`, fit);
      if (JOIN.has(g(`modMapFunction${n}`))) s(`modMapFunctionDest${n}`, ON_DEST);
      else if (g(`modMapFunctionDest${n}`) === ON_DEST) s(`modMapFunctionDest${n}`, 1);
      if (ONCE.has(g(`modMapDest${n}`))) for (const k of ['Source', 'Controller']) if (VOICED.has(g(`modMap${k}${n}`))) s(`modMap${k}${n}`, 0);
    }
  }
  if (get(d, 'voiceControlTimbreACount') + get(d, 'voiceControlTimbreBCount') !== 8) put(d, 'voiceControlTimbreACount', Math.max(0, 8 - get(d, 'voiceControlTimbreBCount')));
  if (get(d, 'arpPatternLeapfrogBw') >= get(d, 'arpPatternLeapfrogFw')) put(d, 'arpPatternLeapfrogBw', Math.max(0, get(d, 'arpPatternLeapfrogFw') - 1));
  if (!get(d, 'timbreEditAlpha') && !get(d, 'timbreEditBeta')) put(d, 'timbreEditAlpha', 1);
  return d;
}
/** Changes that the unit makes along with one: the voices add up to 8, controller amount and depth stay within 100, and what settle() does. */
const ALONG = (r) => {
  if (r.key === 'voiceControlTimbreACount') return (d, v) => { set(d, r.key, v); set(d, 'voiceControlTimbreBCount', 8 - v); };
  if (r.key === 'voiceControlTimbreBCount') return (d, v) => { set(d, r.key, v); set(d, 'voiceControlTimbreACount', 8 - v); };
  const m = /^modMap(ControllerAmount|FunctionDepth)(\d\d)$/.exec(r.key);
  if (m) { const other = `modMap${m[1] === 'FunctionDepth' ? 'ControllerAmount' : 'FunctionDepth'}${m[2]}`; return (d, v) => { const o = cur(d, other); set(d, r.key, clamp(v, Math.max(-1, -1 - Math.min(0, o)), Math.min(1, 1 - Math.max(0, o)))); }; }
  if (r.key === 'vcaEnvelopeAmount' || r.key === 'vcaOffset') return (d, v) => { set(d, r.key, v); set(d, r.key === 'vcaOffset' ? 'vcaEnvelopeAmount' : 'vcaOffset', 1 - v); };
  if (r.key === 'arpPatternLeapfrogBw') return (d, v) => { set(d, r.key, v); if (cur(d, 'arpPatternLeapfrogFw') <= v) set(d, 'arpPatternLeapfrogFw', v + 1); };
  if (r.key.startsWith('timbreEdit')) return (d, v) => { set(d, r.key, v); if (!v) set(d, r.key.endsWith('Alpha') ? 'timbreEditBeta' : 'timbreEditAlpha', 1); };
  if (r.kind === 'hz' && r.key.endsWith('LowLimit')) return (d, v) => { set(d, r.key, v); const high = r.key.replace('Low', 'High'); if (hzPlace(cur(d, high)) < hzPlace(v) + 4.99) set(d, high, placeHz(hzPlace(v) + 5)); };
  if (r.key === 'arpPatternLeapfrogFw' || r.kind === 'hz' || /^modMap(Source|Controller|Function|FunctionDest|Dest)\d\d$/.test(r.key)) return (d, v) => { set(d, r.key, v); settle(d); };
  return (d, v) => set(d, r.key, v);
};
/** The choices of a mod map slot that work together: the unit takes the others off again. */
function viewOf(r) {
  const m = /^modMap(Source|Controller|Function|FunctionDest|Dest)(\d\d)$/.exec(r.key); if (!m) return {};
  if (m[1] === 'Function' || m[1] === 'Dest') return { relayout: true };
  const all = LISTS[r.arg[0]].map((x, i) => [i, x.label]), some = (test) => all.filter(([i]) => test(i));
  const joined = some((i) => i === ON_DEST), other = some((i) => i !== ON_DEST), once = some((i) => !VOICED.has(i));
  return { dynamic: (d) => ({ options: m[1] === 'FunctionDest' ? (JOIN.has(cur(d, `modMapFunction${m[2]}`)) ? joined : other) : ONCE.has(cur(d, `modMapDest${m[2]}`)) ? once : all }) };
}
function paramOf(r) {
  const along = ALONG(r), help = [r.help, r.cc === null ? FILE_ONLY : PANEL_CC.has(r.cc) ? `CC ${r.cc}. It changes the timbre that the panel of the unit shows` : `CC ${r.cc}`].filter(Boolean).join('. ');
  const p = { key: r.key, offset: r.at, section: SECTION[r.group], group: r.group, label: r.label, help, ...(r.slot ? { slot: r.slot } : {}), send: (_v, ctx, d) => (r.cc === null ? null : [message(r, d, ctx)]) };
  if (r.kind === 'b') return { ...p, options: (r.arg[0] ?? 'Off~On').split('~').map((x, i) => [i, x]), ...(r.arg.length ? {} : { control: 'switch' }), get: (d) => (cur(d, r.key) ? 1 : 0), set: along };
  if (r.kind === 'l') return { ...p, options: LISTS[r.arg[0]].map((x, i) => [i, x.label]), control: 'list', get: (d) => cur(d, r.key), set: along, ...viewOf(r) };
  if (r.kind === 'i') { const split = r.key === 'voiceControlSplitPoint'; return { ...p, min: Number(r.arg[0]), max: Number(r.arg[1]), get: (d) => cur(d, r.key), set: along, ...(split ? { format: (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 1}`, parse: noteOf } : {}) }; }
  const [lo, hi, , steps] = KNOBS[r.kind], hz = r.kind === 'hz', offset = lo < 0 && hi === -lo ? steps / 2 : 0, own = dependent(r);
  const min = hz ? (/High/.test(r.key) ? 5 : 0) : -offset, max = hz ? (/High/.test(r.key) ? 1000 : 995) : steps - offset;
  const placeOf = (d) => (hz ? hzPlace(cur(d, r.key)) / steps : controlPlace(r.kind, cur(d, r.key))), of = (d) => clamp(Math.round(placeOf(d) * steps) - offset, min, max), valueAt = (v) => (hz ? Math.max(/High/.test(r.key) ? HIGH_MIN : 0, placeHz(v)) : controlValue(r.kind, (v + offset) / steps));
  const show = (v) => { const x = (v + offset) / steps; return SHOW[r.kind]?.(valueAt(v), x) ?? percent(x); };
  const parse = (s) => { const n = numbers(s); if (n === null) return null; const v = TYPED[r.kind] ? TYPED[r.kind](n, s) : n / 100; return clamp(Math.round((hz ? hzPlace(v) / steps : controlPlace(r.kind, v)) * steps) - offset, min, max); };
  return { ...p, min, max, control: 'knob', get: of, set: (d, v) => { if (v !== of(d)) along(d, valueAt(v)); }, format: show, ...(own ? { dynamic: (d) => ({ format: (v) => own(d, (v + offset) / steps, valueAt(v)) }) } : {}), ...(own && r.kind !== 'hz' && r.key !== 'oscillator2Pitch' && r.kind !== 'delay' ? {} : { parse }) };
}
const noteOf = (s) => { const m = /^\s*([a-g])(#|b)?\s*(-?\d)\s*$/i.exec(String(s)); return m ? { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] ? -1 : 0) + 12 * (Number(m[3]) + 1) : numbers(s); };
const STEPS = 64, RHYTHM = ROW.arpRestSteps;
const stepParams = range(STEPS).map((i) => ({
  key: `step${i}`, offset: RHYTHM.at + (i >> 3), section: 'arp', group: RHYTHM.group, label: `Step ${i + 1} Play`, options: [[0, 'Rest'], [1, 'Note']], help: FILE_ONLY,
  get: (d) => (d[RHYTHM.at + (i >> 3)] >> (i & 7)) & 1, set: (d, v) => { const at = RHYTHM.at + (i >> 3); d[at] = v ? d[at] | (1 << (i & 7)) : d[at] & ~(1 << (i & 7)); }, send: () => null,
}));
const order = (r) => (r.kind === 'steps' ? stepParams : [paramOf(r)]);
/** The rows of a card in the order of the panel: what is on the panel first, then the settings of the MORE menus. */
const FIRST = ['Attack', 'Decay', 'Sustain', 'Release', 'Loop', 'Velocity', 'Rate', 'Amplitude', 'Wave', 'User wave', 'Rhythm', 'On'];
const rankOf = (r) => { const i = FIRST.indexOf(r.label); return i < 0 ? FIRST.length + (r.cc === null ? 1 : 0) : i; };
const PARAMS = Object.keys(SECTION).flatMap((g) => ROWS.filter((r) => r.group === g).map((r, i) => [r, i]).sort((a, b) => (g === 'Mod map' ? 0 : rankOf(a[0]) - rankOf(b[0])) || a[1] - b[1]).flatMap(([r]) => order(r)));

// ------------------------------------------------------------------ the patch page
const TR = museTranslator({ initPatch, patchName, putName, get, put });
const slotText = (bank, i) => `${bank}-${two(i + 1)}`;
/** Bank by CC 32 with 1 to 16, then the patch by a program change 0 to 15. */
const recall = (ctx, bank, i) => [[0xb0 | base(ctx), 32, bank], [0xc0 | base(ctx), i]];
async function openFile() {
  const [file] = await pickFiles('.mmp');
  if (!file) return null;
  const f = readPatchFile(new Uint8Array(await file.arrayBuffer()), file.name);
  if (!f) throw new Error(`${file.name} is not a patch file of the ${N}.`);
  return f;
}
const placeForm = (name) => [{ key: 'name', label: 'Name', type: 'text', value: name, maxlength: NAME }, ...[['bank', 'Bank', BANKS], ['patch', 'Patch', PATCHES]].map(([key, label, n]) => ({ key, label, type: 'select', value: '1', options: range(n, 1).map((i) => ({ value: String(i), label: String(i) })) }))];
async function saveFile(api, d, name) {
  const x = await api.form('Save as a patch file', placeForm(name || 'patch'), 'Save', `Copy the file to the disk of the ${N} (Disk mode) or to a USB stick. Each patch folder holds one file: remove the old one.`);
  if (!x) return false;
  const file = `${patchName(putName(d, x.name)).trim() || 'patch'}.mmp`;
  downloadBlob(patchFile(settle(Uint8Array.from(d))), file);
  api.toast(`Saved. Place on the disk: library/bank${two(Number(x.bank))}/patch${two(Number(x.patch))}/${file}`, 'good', 12000);
  return false;
}
const opened = (api, f, what) => { api.setData(f.data); api.toast(`${what} is in the editor.${f.missing.length ? ` ${f.missing.length} settings that its older system did not have got their starting values.` : ''} Changes with a CC are heard on the unit; the whole patch goes by its file.`, 'info', 8000); };
const TIMBRE_NAMES = ['Timbre A', 'Timbre B'];
const copyTimbre = (d) => { const o = Uint8Array.from(d), t = unit.timbre; o.copyWithin((1 - t) * TIMBRE, t * TIMBRE, (t + 1) * TIMBRE); return o; };
const swapTimbres = (d) => { const o = Uint8Array.from(d); o.set(d.subarray(TIMBRE, 2 * TIMBRE), 0); o.set(d.subarray(0, TIMBRE), TIMBRE); return o; };

const SHARED = 'For both timbres.';
const MOD_KEYS = ['Source', 'Controller', 'ControllerAmount', 'Function', 'FunctionParameter', 'FunctionDest', 'Dest', 'FunctionDepth', 'Solo', 'Mute'];
const envelope = (p, g, s = 'Sustain') => ({ [g]: { ...(/^gEg/.test(p) ? { note: SHARED } : {}), envelope: { keys: { attack: `${p}Attack`, decay: `${p}Decay`, sustain: `${p}${s}`, release: `${p}Release` } } } });
const patchObj = {
  key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: SIZE_ALL, autoLoad: false, init: initPatch, params: PARAMS, cols: 3, name: patchName,
  nameField: { length: NAME, chars: NAME_CHARS, get: patchName, set: putName, help: 'The name is the name of the patch file; MIDI messages do not carry it. The unit itself writes small letters, digits, spaces and signs' },
  target: { label: 'Timbre', options: () => TIMBRE_NAMES.map((l, i) => [i, l]), value: () => unit.timbre, set: (v) => { unit.timbre = Number(v) ? 1 : 0; } },
  sections: [['osc', 'Oscillators and mixer'], ['filter', 'Filters'], ['env', 'Envelopes and VCA'], ['lfo', 'LFOs'], ['mod', 'Mod map'], ['voice', 'Voices and timbres'], ['global', 'Global modulation'], ['delay', 'Delay and output'], ['arp', 'Arpeggiator']].map(([key, label]) => ({ key, label })),
  layout: Object.keys(SECTION).map((group) => (group === 'Mod map' ? { group, wide: true, rows: range(16, 1).map((i) => ({ label: `Slot ${i}`, keys: MOD_KEYS.map((k) => `modMap${k}${two(i)}`) })) } : group === 'Rhythm' ? { group, wide: true } : { group })),
  groupInfo: {
    'Mod map': { note: 'Only in the patch file: MIDI does not carry the mod map. A controller scales the source; a function changes the source, the controller or both.' },
    ...envelope('filterEnvelope', 'Filter envelope'), ...envelope('vcaEnvelope', 'VCA envelope'), ...envelope('gEg1', 'Global envelope 1', 'Sustatin'), ...envelope('gEg2', 'Global envelope 2', 'Sustatin'),
    ...Object.fromEntries(['Global LFO 1', 'Global LFO 2', 'Global random', 'Timbres', 'Delay', 'Arpeggiator', 'Arpeggio directions', 'Output'].map((g) => [g, { note: SHARED }])),
    Arpeggiator: { note: 'For both timbres, but each timbre has its own On.' },
    Rhythm: { note: 'A rest makes the arpeggiator wait for one step. Only in the patch file.', steps: { lanes: { Play: 'Play' }, end: (d) => read(d, ROW.arpRestStepLength) } },
  },
  note: 'A change with a CC is heard at once and is not stored. The whole patch goes by its file: Save as a patch file, then copy it to the disk of the unit.',
  sendAll: { label: 'Send what MIDI carries', title: 'The settings that have a CC, for both timbres (not stored). The mod map, the MORE menus and the global LFOs and envelopes go only by the patch file', memory: false, build: (d, ctx) => Object.assign(allMsgs(d, ctx), { sendKey: 'whole' }) },
  receive: (raw, d, ctx) => {
    const ch = raw[0] & 15, r = (raw[0] & 0xf0) === 0xb0 ? BY_CC.get(raw[1]) : null;
    if (!r || (ch !== base(ctx) && ch !== ((base(ctx) + 1) & 15))) return null;
    const o = Uint8Array.from(d); write(o, r, fromCC(r, raw[2]), r.both ? unit.timbre : 0); return o;
  },
  actions: [
    { label: 'Open a patch file', title: 'A .mmp file from the disk of the unit, into the editor', run: async (api) => { const f = await openFile(); if (f) opened(api, f, patchName(f.data) || 'The patch'); return false; } },
    { label: 'Save as a patch file', title: 'A .mmp file for the disk of the unit, with every setting', run: (api) => saveFile(api, api.data, patchName(api.data)) },
    { label: 'Init', title: 'Start from a basic sound (not sent until you change something or press Send)', run: (api) => { api.setData(initPatch()); return false; } },
    { label: 'Copy to the other timbre', title: 'The other timbre gets all settings of the timbre shown', run: (api) => { api.setData(copyTimbre(api.data)); return false; } },
    { label: 'Swap the timbres', title: 'Timbre A becomes B, and B becomes A', run: (api) => { api.setData(swapTimbres(api.data)); return false; } },
  ],
  slots: {
    label: 'Patches of the unit', banks: range(BANKS, 1).map((b) => [b, `Bank ${b}`]), count: PATCHES, slotLabel: slotText, writable: () => false, recall: (bank, i, ctx) => recall(ctx, bank, i),
    note: `Play loads a patch on the ${N}. The ${N} cannot send a patch or its name over MIDI: to edit one, take its file from the disk of the unit.`,
  },
  generator: true, toCommon: (d) => TR.toCommon(d), fromCommon: (c, b) => TR.fromCommon(c, b),
};

// ------------------------------------------------------------------ controls that a patch does not hold
const PLAY = [[116, 'Tempo', { format: (v) => `${(30 + (270 * v) / 127).toFixed(1)} BPM`, parse: (s) => { const n = numbers(s); return n === null ? null : clamp(Math.round(((n - 30) * 127) / 270), 0, 127); } }], [110, 'Sequencer note value', { format: (v) => clockText(1, v / 127), help: 'Length of a step. The text is for straight note values' }], [1, 'Mod wheel', {}], [11, 'Expression', {}], [64, 'Sustain pedal', { onOff: true }], [71, 'Hold', { onOff: true }], [3, 'Mute the main output', { onOff: true }]];
const playObj = {
  key: 'controls', mainlib: false, page: 'Controls', icon: '◉', label: 'Controls', size: PLAY.length, init: () => Uint8Array.from([38, 64, 0, 127, 0, 0, 0]), cols: 3,
  params: PLAY.map(([cc, label, { onOff, help, ...x }], i) => ({ key: `cc${cc}`, offset: i, group: 'Controls', label, help: `${help ? `${help}. ` : ''}CC ${cc}`, ...(onOff ? { options: [[0, 'Off'], [1, 'On']], control: 'switch' } : { min: 0, max: 127, ...x }), send: (v, ctx) => [[0xb0 | base(ctx), cc, onOff ? (v ? 127 : 0) : v]] })),
  layout: [{ group: 'Controls' }], note: 'Controls of the unit that a patch does not hold. The tempo belongs to the sequence.', name: () => '',
};

// ------------------------------------------------------------------ patch files in the Branch Library, and demo mode
const files = [{
  kind: 'mmp', label: `${N} patch files`, accept: '.mmp', ext: '.mmp',
  identify: (bytes, name) => { const f = readPatchFile(bytes, name); return f ? { name: patchName(f.data) || 'Patch', notes: `${N} patch, file version ${f.version}` } : null; },
  patches: (bytes, entry) => { const f = readPatchFile(bytes, entry?.name ?? ''); return f ? [{ object: 'patch', name: patchName(f.data) || 'Muse patch', data: f.data, tags: [] }] : []; },
  actions: [{ label: 'Open in the editor', title: 'Into the Patch page. Nothing is sent', run: async (api, entry) => {
    const f = readPatchFile(entry.bytes, entry.name); if (!f) throw new Error(`This is not a patch file of the ${N}.`);
    opened(api, f, entry.name); api.g.nav?.('patch'); return false;
  } }],
}, ...seqFiles];
/** Head Library import: the patch of a .mmp file. The name is only in the file name; a file that cannot be used says why. */
function readFile(name, bytes) {
  if (!/\.mmp$/i.test(name)) return null;
  const file = String(name).split(/[\\/]/).pop();
  try { const f = readPatchFile(bytes, file); return f ? [{ object: 'patch', data: f.data, label: file.replace(/\.mmp$/i, '') }] : null; } catch (e) { return Object.assign([], { note: e.message }); }
}
function simulator() {
  const st = { patch: initPatch(), bank: 1, slot: 0, controls: {} };
  return { state: st, handle(m) {
    const s = m[0] & 0xf0, t = m[0] & 15;
    if (s === 0xb0) { const r = BY_CC.get(m[1]); if (r) write(st.patch, r, fromCC(r, m[2]), r.both && t === 1 ? 1 : 0); else if (m[1] === 32) { if (m[2] >= 1 && m[2] <= BANKS) st.bank = m[2]; } else st.controls[m[1]] = m[2]; }
    if (s === 0xc0) st.slot = m[1] & 15;
    return m[0] === 0xf0 ? null : [];
  } };
}

export const def = {
  coverage: 'Edits every setting of a patch file (.mmp) of system 1.4: both timbres, mod map, global LFOs and envelopes, delay, arpeggiator. 95 settings also live by CC. Also sequences (.mmseq), chains (.bank) and chord maps (.mmc) as files. Checked with the maker\'s patch files, and run in an emulator of its program, not on hardware.',
  identity: false, deviceId: false,
  unitSetup: [
    { name: 'RECEIVE CC', value: 'On', where: 'MIDI button of the Programmer', need: 'the changes of the editor to be heard.' },
    { name: 'RECEIVE PGM CHNG', value: 'On', where: 'MIDI button of the Programmer', need: 'the choice of a patch from the editor.' },
    { name: 'MULTI MODE', value: 'On', where: 'MIDI button of the Programmer', need: 'timbre A and timbre B to be reached one by one.' },
    { name: 'MULTI IN B CHANNEL', value: 'One above MIDI IN CHANNEL', where: 'MIDI button of the Programmer', need: 'timbre B to hear the editor.' },
    { name: 'SEND CC', value: 'On', where: 'MIDI button of the Programmer', need: 'the editor to follow the knobs of the unit.' },
  ],
  recognise: () => false, isOwn: () => false,
  describe: (raw) => { const r = (raw[0] & 0xf0) === 0xb0 ? BY_CC.get(raw[1]) : null; return r ? `${N} ${r.group}: ${r.label}` : null; },
  simulate: simulator, files, readFile,
  objects: [patchObj, sequenceObj, chainObj, mapObj, playObj],
  midiNotes: ['With MULTI MODE on, the unit ignores the Split and Stack buttons.', 'A patch is chosen by CC 32 with 1 to 16 (the bank; it needs RECEIVE CC too), then a program change 0 to 15.', 'On the channel SEQ PGM CHNG CHANNEL the same messages choose a sequence.', 'The envelopes and the rate and amplitude of LFO 1 and 2 (CC 12, 13, 15, 16, 79-82, 86-89) change the timbre that the panel shows, or the global LFOs and envelopes while G MOD EDIT is on.', 'Knobs of the unit send on one channel for both timbres: the editor puts them into the timbre it shows.'],
};
export const internals = { unit, PARAMS, allMsgs, recall, swapTimbres, copyTimbre };
export default def;
