// NTS-3 programs <-> the shared model (core/mainlib/common.js): up to four effects. extra keeps the whole program for another NTS-3.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy } from './translate-helpers.js';
import { EFFECTS, FX, TOP, upTo, getValue, putValue, setType, typeOf, typeName, nameAt, setName, initProgram, isProgram } from './korg-nts3-data.js';

const FAMILY = 'korg-nts-3', KINDS = { eq: [3, 4], modulation: [5, 6, 7, 8, 9, 10, 23, 24], delay: [11, 12, 13, 14], reverb: [15, 16, 17, 18, 19], distortion: [25, 26, 27, 28, 29], compressor: [30, 31] };
/** Which setting holds a value of the shared model. */
const PARTS = { eq: {}, modulation: { rate: ['Rate', 'Freq'], depth: ['Depth', 'Shape', 'Shift'], level: ['Dry/Wet'] }, delay: { time: ['Time'], feedback: ['Feedback'], level: ['Dry/Wet'] }, reverb: { time: ['Time'], level: ['Dry/Wet'] }, distortion: { drive: ['Gain', 'Sample'], tone: ['Tone'], level: ['Dry/Wet'] }, compressor: { threshold: ['Threshold'], attack: ['Attack'], release: ['Release'], level: ['Dry/Wet'] } };
const WORDS = [[/PING/, 12], [/HIGH ?PASS/, 13], [/TAPE|ECHO/, 14], [/DELAY/, 11], [/ROOM/, 16], [/SPACE|SHIMMER/, 17], [/RISER/, 18], [/SUBMARINE/, 19], [/REVERB|HALL|PLATE/, 15], [/ENSEMBLE/, 6], [/FLANG/, 7], [/PHAS/, 8], [/TREM/, 9], [/PAN/, 10], [/RING/, 24], [/PITCH|SHIFT|OCTAV|HARMON/, 23], [/CHORUS/, 5], [/FUZZ/, 29], [/FOLD/, 28], [/HARD|DIST/, 27], [/DECIM|CRUSH|LO-?FI/, 25], [/SOFT|OVER|DRIVE|TUBE/, 26], [/LIMIT/, 31], [/COMP/, 30], [/ISOLAT/, 4], [/EQ/, 3]];
const clamp = (v) => Math.max(0, Math.min(1, v)), place = { 1: 'x', 2: 'y', 3: 'd' };
const settingOf = (t, names) => EFFECTS[t].settings.findIndex((s) => names.includes(s));
/** Where a setting stands now: its value, or the place between its ends that the pad gives it. */
const now = (d, k, i) => { const g = (s) => getValue(d, `f${k + 1}s${i + 1}${s}`), a = place[g('a')]; return clamp((a ? g('l') + (g('h') - g('l')) * getValue(d, `f${k + 1}${a}`) / TOP : g('v')) / TOP); };

export function toCommon(d) {
  const effects = {}, others = [];
  for (const k of upTo(FX)) {
    const t = typeOf(d, k), kind = Object.keys(KINDS).find((x) => KINDS[x].includes(t)); if (!getValue(d, `f${k + 1}on`)) continue; if (!kind || effects[kind]) { others.push(typeName(d, k)); continue; }
    effects[kind] = { type: EFFECTS[t].name, ...Object.fromEntries(Object.entries(PARTS[kind]).map(([key, names]) => [key, settingOf(t, names)]).filter(([, i]) => i >= 0).map(([key, i]) => [key, now(d, k, i)])) };
  }
  return { model: COMMON_MODEL, kind: 'effect', name: nameAt(d), effects, extra: { family: FAMILY, model: FAMILY, program: toBase64(d), ...(others.length ? { others } : {}) } };
}
export function fromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null; if (isProgram(mine)) { r.mapped.push('the whole program'); return { data: mine, report: r, choices: [] }; }
  const fx = c?.effects ?? {}, on = (e) => e && (e.level ?? 1) > 0, want = [];
  for (const [kind, e] of [['compressor', fx.compressor], ['distortion', fx.distortion ?? fx.drive], ['eq', fx.eq], ['modulation', fx.modulation ?? fx.chorus], ['delay', fx.delay], ['reverb', fx.reverb]]) if (on(e)) { const w = String(e.type ?? '').toUpperCase(), t = WORDS.find(([re, n]) => KINDS[kind].includes(n) && re.test(w))?.[1] ?? KINDS[kind][0]; want.push([kind, e, t]); }
  if (!want.length) { r.dropped.push('No effect in the source sound: the program keeps its settings'); return { data: Uint8Array.from(isProgram(base) ? base : initProgram()), report: tidy(r), choices: [] }; }
  const d = initProgram(c?.name || 'Program'); putValue(d, 'routing', 0); want.slice(FX).forEach(([kind]) => r.dropped.push(`the ${kind}: only four effects`));
  upTo(FX).forEach((k) => putValue(d, `f${k + 1}on`, 0));
  want.slice(0, FX).forEach(([kind, e, t], k) => {
    setType(d, k, t); putValue(d, `f${k + 1}on`, 1); (String(e.type ?? '').toUpperCase() === EFFECTS[t].name.toUpperCase() ? r.mapped : r.approximated).push(`${e.type ?? kind} as ${EFFECTS[t].name}`);
    upTo(EFFECTS[t].settings.length).forEach((i) => putValue(d, `f${k + 1}s${i + 1}a`, 0)); // the values of the source stand still until something on the pad is chosen to move them
    for (const [key, names] of Object.entries(PARTS[kind])) { const i = settingOf(t, names); if (i >= 0 && typeof e[key] === 'number' && Number.isFinite(e[key])) putValue(d, `f${k + 1}s${i + 1}v`, Math.round(clamp(e[key]) * TOP)); }
  });
  setName(d, c?.name || 'Program'); return { data: d, report: tidy(r), choices: [] };
}
