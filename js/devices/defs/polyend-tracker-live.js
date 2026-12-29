// Polyend Tracker, Tracker Mini, Tracker+: the Live page. The controllers that their mixer (71 to 82), their Performance mode (41 to 48, 51 to
// 62) and the synthesizer selected on a Mini or a Tracker+ (110 to 119) take. Values as the unit works them out of 0 to 127; compared with its program in tools/polyend/check_tracker.mjs. docs/devices/polyend-tracker.md.
import * as T from './polyend-tracker-data.js';
import { P, PATTERNS } from './polyend-tracker-protocol.js';
import { inDb, nearest, number } from './polyend-tracker-instrument.js';

const range = (n) => Array.from({ length: n }, (_, i) => i), PLACES = 12, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** In the data: 12 levels (0 to 100), 8 patterns, the effect of each of the 12 places, their controller values. */
const LEVELS = 0, PATTERN = 12, EFFECT = 20, VALUE = 32, SYNTH = 44; export const LIVE_SIZE = 44;
export const LEVEL_CC = 71, PATTERN_CC = 41, PLACE_CC = 51, ofHundred = (v) => Math.trunc((v * 100) / 127), mostPatterns = 128;
/** The amount that a controller value gives an effect of the Performance mode. */
export const amountOf = (v, lo, hi) => lo + Math.trunc((v * (hi - lo)) / 127);
const LEVEL_NAMES = [...range(8).map((k) => `Track ${k + 1}`), 'Delay', 'Reverb', 'Dry mix', 'Line in'], PLACES_IN_PROJECT = [...range(8).map((k) => P.volumes + k), P.delayVolume, P.reverb, P.dry, P.line];

/** The controllers of a synthesizer: [controller, name, its text for a value 0 to 127, the value it starts with]. */
const SYNTH_CC = [...range(6).map((k) => [110 + k, `Macro ${k + 1}`, (v) => v, k ? 0 : 64]), [116, 'Delay send', (v) => Math.round((v * 100) / 127), 0], [117, 'Reverb send', (v) => Math.round((v * 100) / 127), 0], [118, 'Panning', (v) => Math.round((v * 200) / 127) - 100, 64], [119, 'Gain', (v) => Math.round(2 * ((v * 108) / 127 - 96)) / 2, 102]];
export const synthValue = (cc, v) => SYNTH_CC.find(([c]) => c === cc)[2](v);
export function initLive() { const d = new Uint8Array(LIVE_SIZE).fill(86, LEVELS, PATTERN); d.fill(1, PATTERN, EFFECT); for (let k = 0; k < PLACES; k++) { d[EFFECT + k] = k + 1; d[VALUE + k] = 64; } return d; }
/** What the project on the Project page has: its levels, the patterns of the tracks and the effects of the Performance mode. */
export function fromProject(d, project) { const o = Uint8Array.from(d); PLACES_IN_PROJECT.forEach((at, k) => { o[LEVELS + k] = project[at]; }); for (let k = 0; k < 8; k++) o[PATTERN + k] = clamp(project[P.perfPattern + 2 * k], 1, mostPatterns); for (let k = 0; k < PLACES; k++) o[EFFECT + k] = project[P.perfEffect + k]; return o; }
export function toProject(d, project) { const o = Uint8Array.from(project); PLACES_IN_PROJECT.forEach((at, k) => { o[at] = d[LEVELS + k]; }); return o; }

/** effects: the list of the Performance mode; synths: the unit has synthesizers. */
export function livePage({ effects = T.PERFORMANCE, synths = false } = {}) {
  const byte = (at) => ({ offset: at, size: 1, get: (d) => d[at], set: (d, v) => { d[at] = v; } }), effectOf = (d, k) => effects[d[EFFECT + k] - 1] ?? null;
  const amountText = (e, v) => { const x = amountOf(v, e[1], e[2]); return e[3] ? e[3][x] : String(x); };
  const params = [
    ...LEVEL_NAMES.map((label, k) => ({ key: `level${k}`, label, group: 'Mixer', ...byte(LEVELS + k), ...inDb(T.TRACK_DB), cc: LEVEL_CC + k, value: (d) => nearest(ofHundred, d[LEVELS + k]) })),
    ...range(8).map((k) => ({ key: `pattern${k}`, label: `Track ${k + 1}`, group: 'Patterns', ...byte(PATTERN + k), control: 'list', options: range(Math.min(mostPatterns, PATTERNS)).map((i) => [i + 1, `Pattern ${i + 1}`]), cc: PATTERN_CC + k, value: (d) => d[PATTERN + k] - 1 })),
    ...range(PLACES).flatMap((k) => [
      { key: `effect${k}`, label: `Place ${k + 1}`, group: 'Performance', ...byte(EFFECT + k), control: 'list', relayout: true, lineStart: k % 2 === 0, keepNext: true, options: [[0, 'None'], ...effects.map((e, i) => [i + 1, e[0]])], help: 'The effect that the unit has at this place. It has no controller: set it on the unit, or take it from the project.' },
      { key: `amount${k}`, label: 'Value', group: 'Performance', ...byte(VALUE + k), min: 0, max: 127, control: 'knob', cc: PLACE_CC + k, value: (d) => d[VALUE + k], dynamic: (d) => { const e = effectOf(d, k); return e ? { format: (v) => amountText(e, v), parse: (t) => { const at = e[3] ? e[3].findIndex((x) => x.toLowerCase() === String(t).trim().toLowerCase()) : -1, n = at >= 0 ? at : number(t); return n == null ? null : nearest((v) => amountOf(v, e[1], e[2]), clamp(Math.round(n), e[1], e[2])); } } : { hidden: true }; } },
    ]),
    ...(synths ? SYNTH_CC.map(([cc, label, of], k) => ({ key: `synth${k}`, label, group: 'Synth', ...byte(SYNTH + k), min: 0, max: 127, control: 'knob', lineStart: k === 6, bipolar: cc === 118, cc, value: (d) => d[SYNTH + k], format: (v) => (cc === 119 ? `${of(v).toFixed(2)} dB` : cc === 116 || cc === 117 ? (T.SEND_DB[of(v)] == null ? '-inf dB' : `${T.SEND_DB[of(v)].toFixed(2)} dB`) : String(of(v))) })) : []),
  ];
  const layout = ['Mixer', ...(synths ? ['Synth'] : []), 'Patterns', 'Performance'].map((group) => ({ group }));
  const info = { ...(synths ? { Synth: { wide: true, note: 'For the synth selected as the instrument on the unit. A bipolar macro ends at 126.' } } : {}), Mixer: { wide: true }, Patterns: { wide: true, note: 'Which pattern each track plays. Only while the unit shows its Performance mode.' }, Performance: { wide: true, note: 'Only while the unit shows its Performance mode, for the tracks chosen there.' } };
  const messageOf = (p, d, channel) => (p?.cc ? Uint8Array.of(0xb0 | channel, p.cc, p.value(d)) : null), init = () => { const d = new Uint8Array(LIVE_SIZE + (synths ? SYNTH_CC.length : 0)); d.set(initLive()); if (synths) SYNTH_CC.forEach(([, , , v], k) => { d[SYNTH + k] = v; }); return d; };
  return { params, layout, info, init, size: init().length, message: messageOf, some: (group, d, channel) => params.filter((p) => p.group === group).map((p) => messageOf(p, d, channel)) };
}
const PAGE = livePage(); export const { params: LIVE_PARAMS, layout: LIVE_LAYOUT, info: LIVE_INFO } = PAGE;
export const mixerMessages = (d, channel) => PAGE.some('Mixer', d, channel);
