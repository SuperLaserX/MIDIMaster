// Patterns of the Melbourne Instruments Nina: four tracks (layers) of up to 64 steps, each with the preset that it plays. NNN_NAME.json in a
// NINA_PATTERN_BANK_<NAME>.zip. The page works on the JSON itself, so everything that this editor does not know stays. Checked with the unit's own
// program in our emulator. docs/devices/melbourne-instruments-nina.md.
import { full } from './melbourne-nina-data.js';
import * as X from './melbourne-nina-protocol.js';
import { layerOf, valueIn, putIn, print } from './melbourne-nina-layers.js';
import { placeOf } from './melbourne-nina-sound.js';

/** 24 ticks a step, as the unit counts; a step is a 16th note. */
export const TRACKS = 4, STEPS = 64, STEP = 24, PPQ = 4 * STEP, GATE = 12, TIE = 0x7ffffffe, LATE = 1024, UNLOCK = 0x10000;
export const CHANCES = ['100 %', '80 %', '60 %', '40 %', '20 %', '1 of 2', '2 of 2', '1 of 3', '2 of 3', '3 of 3', '1 of 4', '3 of 4', '4 of 4'];
/** What a step can lock, by its number in the file. */
export const LOCKS = ['~VCO_1_Tune_Fine', '~VCO_2_Tune_Fine', '~Wave_Tune_Fine', '~VCO_1_Tune_Octave', '~VCO_2_Tune_Octave', '~Wave_Tune_Coarse', '~Glide', '~VCO_1_Width', '~VCO_2_Width', '~Wave_Shape', '~Noise_Mode', '~VCO_1_Blend', '~VCO_2_Blend', '~Mix_Wave', '~LFO_1_Rate', '~LFO_2_Rate', '~Mix_VCO_1', '~Mix_VCO_2', '~Mix_XOR', '~LFO_1_Gain', '~LFO_2_Gain',
  '~VCF_Resonance', '~VCF_Cutoff', '~Mod_Setting:Drive', '~VCF_Env_Mod', '~VCF_Attack', '~VCF_Decay', '~VCF_Sustain', '~VCF_Release', '~VCA_Attack', '~VCA_Decay', '~VCA_Sustain', '~VCA_Release', '~Spin_Rate', '~Morph_Value', '~Macro_Osc_Coarse_Tune', '~Macro_Osc_Fine_Tune', '~Macro_Osc_Type', '~Mod_Setting:Macro_Colour', '~Mod_Setting:Macro_Timbre', '~Mod_Setting:Macro_Level'];

/** The settings of a track that a layer does not have. */
export const TRACK_ROWS = [{ p: '/drm/track_prob', label: 'Track probability', help: 'Counts for the steps with 100 %' }, { p: '/drm/track_play_mode', label: 'Direction', list: ['Forward', 'Backward', 'Ping Pong', 'Random'] }, { p: '/drm/track_clk_divider', label: 'Clock multiplier', list: ['2', '1', '1/2', '1/3', '1/4'] }, { p: '/drm/track_seq_en', label: 'Note passthrough', list: ['Off', 'On'], help: 'On: a keyboard can play the sound of the track too' }];
export const PATTERN_ROWS = [{ p: '/drm/pattern_len', label: 'Change length', count: [16, 496], help: 'Steps until the next pattern of a chain' }, { p: '/drm/shuffle', label: 'Shuffle', shows: [-100, 100, ''] }];

const range = (n) => Array.from({ length: n }, (_, i) => i), hex = (v, n) => (v >>> 0).toString(16).toUpperCase().padStart(n, '0'), signed = (v, bits) => (v >= 2 ** (bits - 1) ? v - 2 ** bits : v), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// ------------------------------------------------------------------ one step
export const EMPTY = '400000640000000C00000000000000000000';
/** The 36 digits of a step -> { root, offs: [note 2, note 3], vel, gate, chance, late, on, use: [root, 2, 3] }; null when it is something else. */
export function stepOf(t) {
  if (!/^[0-9A-F]{32}[01]{4}$/i.test(t)) return null; const v = (a, n) => parseInt(t.slice(a, a + n), 16);
  return { root: v(0, 2), offs: [signed(v(2, 2), 8), signed(v(4, 2), 8)], vel: v(6, 2), gate: v(8, 8), chance: v(16, 8), late: signed(v(24, 8), 32), on: t[32] === '1', use: [t[33] === '1', t[34] === '1', t[35] === '1'] };
}
export const stepText = (s) => `${hex(s.root, 2)}${hex(s.offs[0] & 255, 2)}${hex(s.offs[1] & 255, 2)}${hex(s.vel, 2)}${hex(s.gate, 8)}${hex(s.chance, 8)}${hex(s.late, 8)}${s.on ? 1 : 0}${s.use.map((u) => (u ? 1 : 0)).join('')}`;
/** The notes that a step plays: none without the root note; the unit limits them to 0-127. */
export const notesOf = (s) => (s?.on && s.use[0] ? [...new Set([s.root, s.root + s.offs[0], s.root + s.offs[1]].filter((_, i) => s.use[i]).map((n) => clamp(n, 0, 127)))] : []);
/** The locks of a step: [[number, value 0-65536]]; null when it is something else. */
export function locksOf(t) { if (!/^([0-9A-F]{2}){1}([0-9A-F]{12})*$/i.test(t) || parseInt(t.slice(0, 2), 16) !== (t.length - 2) / 12) return null; return range((t.length - 2) / 12).map((i) => [parseInt(t.slice(2 + 12 * i, 6 + 12 * i), 16), parseInt(t.slice(6 + 12 * i, 14 + 12 * i), 16)]); }
export const lockText = (list) => `${hex(list.length, 2)}${list.map(([k, v]) => `${hex(k, 4)}${hex(v, 8)}`).join('')}`;

// ------------------------------------------------------------------ the file
const entry = (list, path) => list.find((e) => e?.path === full(path));
export { layerOf };
export const common = (j, path) => valueIn(j.common, path), setCommon = (j, path, v) => putIn(j.common, path, v);
export const layer = (j, t, path) => valueIn(layerOf(j, t).params, path), setLayer = (j, t, path, v) => putIn(layerOf(j, t).params, path, v);
const stepPath = (i, what) => `/drm/pattern/step_${i}_${what}`;
export const stepAt = (j, t, i, what = 'notes') => entry(layerOf(j, t).params, stepPath(i, what))?.str_value ?? (what === 'notes' ? EMPTY : '00');
export function setStep(j, t, i, text, what = 'notes') { const l = layerOf(j, t).params, e = entry(l, stepPath(i, what)); if (e) e.str_value = text; else l.push({ path: stepPath(i, what), str_value: text }); }

/** A pattern file -> its JSON, or null when it is none. */
export function readPattern(bytes) {
  let j; try { j = JSON.parse(typeof bytes === 'string' ? bytes : new TextDecoder().decode(bytes)); } catch { return null; }
  if (!Array.isArray(j?.common) || !Array.isArray(j.layers) || range(TRACKS).some((t) => !Array.isArray(layerOf(j, t)?.params) || !layerOf(j, t).patch)) return null;
  return j.layers.some((l) => l.params.some((e) => /^\/drm\/pattern\/step_/.test(e?.path))) ? j : null;
}
/** The file, laid out as the unit writes it. */
export const writePattern = (j) => new TextEncoder().encode(print(j));

/** The preset that a track plays, as the editor's bytes; and back into the track. */
export const presetOf = (j, t) => { const p = layerOf(j, t).patch; return X.readPatch(JSON.stringify(p), String(p.name ?? `TRACK_${t + 1}`)); };
export const presetName = (j, t) => String(layerOf(j, t).patch.name ?? '');
export function setPreset(j, t, d) { const l = layerOf(j, t), p = JSON.parse(new TextDecoder().decode(X.writePatch(d))); l.patch = { ...p, name: X.nameOf(d) }; }

/** An empty pattern of our own: four tracks of 16 steps. */
export function initPattern() {
  const own = [['~Layer_Num_Voices', 3 / 13], ['~Output_Routing', 6 / 7], ['~Midi_Low_Note_Filter', 0], ['~Midi_High_Note_Filter', 127 / 128], null, ['~Octave_Offset', 5 / 11], ['~CV_A_Select', 0], ['~CV_B_Select', 1 / 4], ['~MPE_Mode', 0], ['~Patch_Volume', 1]], v = (p, x) => ({ path: full(p), value: Math.fround(x) });
  return {
    version: '0.1.0', revision: 1, common: [['~MPE_Lower_Zone_Num_Channels', 0], ['~MPE_Upper_Zone_Num_Channels', 0], ['/drm/pattern_len', 0], ...range(TRACKS).map((t) => [`/drm/track_on_${t}`, 1]), ['/drm/shuffle', 0.5]].map(([p, x]) => v(p, x)),
    layers: range(TRACKS).map((t) => ({ layer_num: t + 1, bank_num: 1, patch_num: 1, params: [...own.map((x) => (x ? v(...x) : v('~Midi_Channel_Filter', (t + 1) / 17))), ...range(STEPS).flatMap((i) => [{ path: stepPath(i, 'notes'), str_value: EMPTY }, { path: stepPath(i, 'params'), str_value: '00' }]), v('/drm/track_length', 15 / 64), v('/drm/track_prob', 1), v('/drm/track_seq_en', 0), v('/drm/track_play_mode', 0), v('/drm/track_clk_divider', 1 / 5)], patch: { ...JSON.parse(new TextDecoder().decode(X.writePatch(X.initPatch('INIT')))), name: 'INIT' } })),
  };
}

// ------------------------------------------------------------------ a track in the shared pattern model
export const trackLength = (j, t) => placeOf(layer(j, t, '/drm/track_length') ?? 0, STEPS) + 1;
export const setTrackLength = (j, t, n) => setLayer(j, t, '/drm/track_length', (clamp(n, 1, STEPS) - 1) / STEPS);
/** The notes and locks of a track as { events, length }: every note of a step carries what belongs to the whole step. */
export function trackEvents(j, t) {
  const events = [], length = trackLength(j, t);
  for (let i = 0; i < length; i++) {
    const s = stepOf(stepAt(j, t, i)), tie = s?.gate === TIE;
    for (const note of notesOf(s)) events.push({ part: 'x', tick: i * STEP, note, vel: clamp(s.vel, 1, 127), gate: tie ? STEP : Math.max(1, s.gate), tie: tie ? 1 : 0, chance: s.chance, late: s.late });
    for (const [k, v] of locksOf(stepAt(j, t, i, 'params')) ?? []) if (k < LOCKS.length) events.push({ part: 'x', tick: i * STEP, ctl: k, value: v });
  }
  return { events, length: length * STEP };
}
/** Of what the notes of a step say, the value that is new; else the old one. */
const newer = (list, key, was) => list.map((e) => e[key]).find((v) => v !== undefined && v !== was) ?? was;
/** Events -> the steps of a track (changed in place). Steps past the length keep what they have. left: notes that found no room. */
export function putEvents(j, t, { events, length }) {
  const n = clamp(Math.round(length / STEP), 1, STEPS), by = range(n).map(() => ({ notes: [], locks: new Map() })); let left = 0;
  for (const e of events) {
    let i = Math.round(e.tick / STEP); if (i === n && e.tick < n * STEP) i = n - 1; const s = by[i]; if (!s) continue; const off = e.tick - i * STEP;
    if (e.ctl !== undefined) { if (e.ctl >= 0 && e.ctl < LOCKS.length) s.locks.set(Number(e.ctl), clamp(Math.round(e.value), 0, UNLOCK)); } else if (e.note !== undefined && !s.notes.some((x) => x.note === e.note)) s.notes.push(off ? { ...e, late: clamp(Math.round(off / (STEP / 2) * LATE), -LATE, LATE) } : e);
  }
  by.forEach(({ notes, locks }, i) => {
    const text = stepAt(j, t, i), was = stepOf(text) ?? stepOf(EMPTY), old = notesOf(was), now = notes.slice(0, 3); left += notes.length - now.length;
    const loud = clamp(was.vel, 1, 127), vel = clamp(Math.round(newer(now, 'vel', loud)), 1, 127), shown = was.gate === TIE ? STEP : Math.max(1, was.gate), tied = newer(now, 'tie', was.gate === TIE ? 1 : 0), gate = clamp(Math.round(newer(now, 'gate', shown)), 1, STEPS * STEP), chance = newer(now, 'chance', was.chance), late = newer(now, 'late', was.late);
    const same = old.length === now.length && now.every((e) => old.includes(e.note)) && vel === loud && gate === shown && !!tied === (was.gate === TIE) && chance === was.chance && late === was.late;
    if (!same) {
      if (!now.length) setStep(j, t, i, stepText({ ...was, on: false }));
      else { const list = now.map((e) => e.note), root = list.includes(was.root) ? was.root : list[0], rest = list.filter((x) => x !== root); setStep(j, t, i, stepText({ root, offs: [0, 1].map((k) => (rest[k] === undefined ? 0 : rest[k] - root)), vel: vel === loud ? was.vel : vel, gate: tied ? TIE : gate, chance, late, on: true, use: [true, rest.length > 0, rest.length > 1] })); }
    }
    const had = locksOf(stepAt(j, t, i, 'params')); if (!had) return; const keep = had.filter(([k]) => k >= LOCKS.length || locks.has(k)).map(([k, v]) => [k, k < LOCKS.length ? locks.get(k) : v]), add = [...locks].filter(([k]) => !had.some(([x]) => x === k)).sort((a, b) => a[0] - b[0]), out = lockText([...keep, ...add]);
    if (out !== lockText(had)) setStep(j, t, i, out, 'params');
  });
  if (n !== trackLength(j, t)) setTrackLength(j, t, n); return { left };
}

// ------------------------------------------------------------------ the 16-step sequencer of a preset
export const SEQ_STEPS = 16, SEQ_NOTES = 12;
const seqOf = (t) => (/^[0-9A-F]{26}$/i.test(t) ? { state: parseInt(t.slice(0, 2), 16), notes: range(SEQ_NOTES).map((i) => parseInt(t.slice(2 + 2 * i, 4 + 2 * i), 16)).filter((n) => n < 128) } : null);
const seqText = (state, notes) => `${hex(state, 2)}${range(SEQ_NOTES).map((i) => hex(notes[i] ?? 255, 2)).join('')}`;
/** The steps as notes: a note is half a step long, a tied one sounds to the middle of the step where the tie ends. */
export function seqEvents(texts, count) {
  const steps = texts.map(seqOf), events = [];
  for (let i = 0; i < count; i++) { const s = steps[i]; if (!s || (s.state !== 0 && s.state !== 0x80)) continue; let end = i; if (s.state === 0x80) while (end + 1 < count && steps[end + 1]?.state & 0x60) { end++; if (steps[end].state & 0x20) break; } for (const note of s.notes) events.push({ part: 'x', tick: i * STEP, note, vel: 127, gate: (end - i) * STEP + GATE }); }
  return events;
}
/** Notes -> the texts of the steps. A note of more than a step ties the steps under it; nothing else starts there. */
export function seqTexts(texts, count, events) {
  const by = range(count).map(() => []), out = [...texts]; let left = 0;
  for (const e of events) { const i = clamp(Math.round(e.tick / STEP), 0, SEQ_STEPS); if (e.note === undefined || i >= count) continue; if (!by[i].some((x) => x.note === e.note)) by[i].push(e); }
  for (let i = 0; i < count;) {
    const list = by[i].slice(0, SEQ_NOTES), long = Math.min(count - 1 - i, Math.max(0, ...list.map((e) => Math.ceil(((e.gate ?? GATE) - STEP / 2) / STEP - 1e-9)))), end = i + long; left += by[i].length - list.length; for (let k = i + 1; k <= end; k++) left += by[k].length;
    const put1 = (k, state, notes) => { const was = seqOf(texts[k]); if (was && (state ? was.state === state : !(was.state & 0xe0)) && (state & 0x60 || (was.state === 0x10 ? !notes.length : was.notes.length === notes.length && notes.every((n) => was.notes.includes(n))))) return; out[k] = seqText(state, notes); };
    put1(i, long ? 0x80 : 0, list.map((e) => e.note)); for (let k = i + 1; k <= end; k++) put1(k, k === end ? 0x20 : 0x40, []); i = end + 1;
  }
  return { texts: out, left };
}
