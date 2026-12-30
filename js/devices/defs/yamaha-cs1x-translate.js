// Yamaha CS1x and CS2x <-> the shared sound model (core/mainlib/common.js): a performance is a patch whose oscillators are its layers, each with a voice of the
// unit; cutoff, envelopes and LFO are offsets to what the voice has.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { categoryFromName } from '../../core/mainlib/categories.js';
import { tidy, clamp, hashBytes, nearestName, optionFeatures, placeFeatureReported, effectKind } from './translate-helpers.js';
import { readValue, writeValue } from './yamaha-motif-format.js';

const CATEGORY = [null, 'ac-piano', 'mallet', 'organ', 'ac-guitar', 'bass', 'strings', 'strings', 'ac-brass', 'flute', 'flute', 'hard-lead', 'soft-pad', 'synth-fx', 'ethnic', 'percussion', 'sound-fx', 'drums', 'other-synth', 'choir', 'combination', 'other-synth', 'arpeggio'];
const MAIN = [[/bass/, 5], [/lead/, 11], [/pad/, 12], [/vox|choir|vocal/, 19], [/string|orchestra/, 6], [/brass/, 8], [/sax|wind/, 9], [/flute/, 10], [/organ|accordion/, 3], [/guitar|plucked|fretted/, 4], [/ethnic/, 14], [/piano|key/, 1], [/bell|mallet/, 2], [/drum|groove|beat/, 17], [/percussion/, 15], [/sound-fx/, 16], [/synth-fx|hit/, 13], [/arpeggio|sequence|pulsating/, 22]];
const LFOS = [[0, 'Saw'], [1, 'Triangle'], [2, 'Sample & hold']], both = (x) => Math.max(-1, Math.min(1, x || 0));

export function csTranslator({ id, F, init, layerAt, commonAt, fxAt, ctrlAt, VOICES, voiceName, typeOptions, startEffect }) {
  /** Every voice a layer can play: [bank, program, name]. */
  const ALL = VOICES.flatMap(([m, l, , names]) => [...names].map(([p, t]) => [m << 7 | l, p, m === 63 ? t.slice(3) : t])), NAMES = ALL.map((v) => v[2]), XG = ALL.findIndex(([b]) => b === 0);
  const find = (re) => { const i = NAMES.findIndex((n, k) => k >= XG && re.test(n)); return i < 0 ? null : i; };
  const PLAIN = [['Saw', /^Saw/], ['Square', /^Square/], ['Sine', /^Sine/], ['Pulse', /^Pulse/]].map(([t, re]) => [find(re), t]).filter(([i]) => i !== null), features = optionFeatures('osc-wave', PLAIN, id);
  const category = (d) => CATEGORY[d[commonAt + 8]] ?? null, setVoice = (d, l, i) => { writeValue(d, layerAt(l), 1, ALL[i][0]); d[layerAt(l) + 2] = ALL[i][1]; };
  function toCommon(d) {
    const g = (l, o) => d[layerAt(l) + o], on = [0, 1, 2, 3].filter((l) => g(l, 22)), l = on[0] ?? 0, c = (o) => d[ctrlAt + o], fx = {}, type = readValue(d, fxAt + 4, 1);
    if (g(l, 14)) fx.reverb = { type: typeOptions('reverb').find(([v]) => v === readValue(d, fxAt, 1))?.[1] ?? 'Reverb', level: unit(g(l, 14)) };
    if (g(l, 13)) fx.modulation = { type: typeOptions('chorus').find(([v]) => v === readValue(d, fxAt + 2, 1))?.[1] ?? 'Chorus', level: unit(g(l, 13)) };
    if (type && g(l, 15)) { const t = typeOptions('variation').find(([v]) => v === type)?.[1]; if (t && !/thru/i.test(t)) fx.insert = { type: t, level: 1 }; }
    return {
      model: COMMON_MODEL, kind: 'patch', name: F.nameOf('performance')(d),
      voice: { mode: g(l, 3) ? 'poly' : 'mono', portamento: { on: !!c(7), time: unit(c(8)) }, bendUp: c(3) - 64, bendDown: c(3) - 64 },
      osc: on.map((n) => ({ wave: `rom:${voiceName(readValue(d, layerAt(n), 1), g(n, 2)) || `Voice ${g(n, 2) + 1}`}`, coarse: g(n, 4) - 64, fine: 0, level: unit(g(n, 7)), pan: g(n, 10) ? (g(n, 10) - 64) / 63 : 0, low: g(n, 11), high: g(n, 12), velLow: g(n, 27), velHigh: g(n, 28) })),
      filter: { type: 'lpf', cutoff: unit(g(l, 17)), resonance: unit(g(l, 18)), env: { attack: unit(g(l, 35)), decay: unit(g(l, 36)), sustain: unit(g(l, 37)), release: unit(g(l, 38)) }, lfo1: Math.max(0, (g(l, 34) - 64) / 15) },
      amp: { level: unit(d[commonAt + 9]), env: { attack: unit(g(l, 19)), decay: unit(g(l, 20)), sustain: unit(g(l, 29)), release: unit(g(l, 21)) }, lfo1: Math.max(0, (g(l, 32) - 64) / 31) }, pitch: { lfo1: Math.max(0, (g(l, 33) - 64) / 63) },
      ...(g(l, 31) < 3 ? { lfo: [{ wave: ['saw', 'triangle', 'sample-hold'][g(l, 31)], rate: unit(g(l, 30)) }] } : {}), effects: fx,
      extra: { family: id, model: id, object: 'performance', data: toBase64(d), match: hashBytes(d) },
    };
  }
  function fromCommon(c, base) {
    const r = emptyReport(), x = c?.extra?.family === id && c.extra.object === 'performance' ? fromBase64(c.extra.data) : null, setName = F.setName('performance');
    if (x?.length === init().length) { const d = Uint8Array.from(x); if (c.name && F.nameOf('performance')(d) !== c.name) setName(d, c.name); r.mapped.push('the whole performance'); return { data: d, report: tidy(r) }; }
    const d = init(), choices = [], v = c?.voice || {}, f = c?.filter || {}, a = c?.amp || {}, lfo = c?.lfo?.[0], name = c?.name ?? (base?.length === d.length ? F.nameOf('performance')(base) : ''), list = (c?.osc || []).filter((o) => o && o.on !== false), count = Math.max(1, Math.min(4, list.length));
    if (name) setName(d, name);
    d[commonAt + 8] = MAIN.find(([re]) => re.test(categoryFromName(name)?.id ?? ''))?.[1] ?? 0;
    const put = (o, value, what, min = 0) => { if (!Number.isFinite(value)) return; d[ctrlAt + o] = clamp(value, min, 127); r.mapped.push(what); };
    if (v.bendUp !== undefined) put(3, clamp(64 + Math.abs(v.bendUp), 64, 88), 'Pitch bend');
    if (v.portamento) { put(7, v.portamento.on ? 1 : 0, 'Portamento'); put(8, fromUnit(v.portamento.time), 'Portamento'); }
    if (a.level !== undefined) { d[commonAt + 9] = fromUnit(a.level); r.mapped.push('Level'); }
    if (list.length > 4) r.dropped.push(`${list.length - 4} oscillator(s) beyond 4`);
    if (v.mode === 'unison') r.dropped.push('Unison');
    if (f.type && f.type !== 'lpf' && f.type !== 'off') r.approximated.push(`Filter ${f.type}: this unit has a low pass filter`);
    const fresh = init();
    for (let l = 0; l < 4; l++) {
      if (l >= count) { d.set(fresh.subarray(layerAt(l), layerAt(l) + 41), layerAt(l)); d[layerAt(l) + 22] = 0; continue; }
      const o = list[l] ?? {}, s = (at, value, what, min = 0) => { if (!Number.isFinite(value)) return; d[layerAt(l) + at] = clamp(value, min, 127); if (what) r.mapped.push(what); }, w = String(o.wave ?? 'saw');
      const apply = (y, i) => { if (i !== null) setVoice(y, l, i); };
      if (/^(rom|sample):/.test(w)) { const i = nearestName(w.replace(/^\w+:/, ''), NAMES); if (i < 0) { apply(d, PLAIN[0][0]); r.dropped.push(`Layer ${l + 1}: no voice like ${w.replace(/^\w+:/, '')}`); } else { apply(d, i); r.approximated.push(`Layer ${l + 1}: ${w.replace(/^\w+:/, '')} \u2192 ${NAMES[i]}`); } }
      else apply(d, placeFeatureReported(r, choices, `Layer ${l + 1} voice`, 'osc-wave', w, features, 'saw', { apply }));
      if (v.mode) s(3, v.mode === 'mono' || v.mode === 'legato' ? 0 : 1, 'Mono / poly');
      s(4, clamp(64 + (typeof o.coarse === 'number' ? o.coarse : 0) + 12 * (v.octave || 0), 40, 88), 'Pitch'); if (o.fine) r.dropped.push('Fine tuning in cents: the layers detune in Hz');
      s(7, o.level === undefined ? 100 : fromUnit(o.level), 'Volume'); if (typeof o.pan === 'number') s(10, 64 + 63 * o.pan, 'Pan', 1);
      if (typeof o.low === 'number') s(11, o.low, 'Note limits'); if (typeof o.high === 'number') s(12, o.high); if (typeof o.velLow === 'number') s(27, o.velLow, 'Velocity limits', 1); if (typeof o.velHigh === 'number') s(28, o.velHigh, null, 1);
      if (f.type === 'off') s(17, 127); else if (f.cutoff !== undefined) s(17, fromUnit(f.cutoff), 'Cutoff');
      if (f.resonance !== undefined) s(18, fromUnit(f.resonance), 'Resonance', 1);
      if (f.env && f.envDepth) { s(35, fromUnit(f.env.attack), 'Filter EG', 1); s(36, fromUnit(f.env.decay), null, 1); s(37, fromUnit(f.env.sustain ?? 1)); s(38, fromUnit(f.env.release), null, 1); }
      if (a.env) { s(19, fromUnit(a.env.attack), 'Amplitude EG', 1); s(20, fromUnit(a.env.decay), null, 1); s(29, fromUnit(a.env.sustain ?? 1)); s(21, fromUnit(a.env.release), null, 1); }
      if (lfo?.wave) s(31, placeFeatureReported(r, l ? [] : choices, 'LFO wave', 'lfo-wave', lfo.wave, optionFeatures('lfo-wave', LFOS, id), 'triangle', { apply: (y, val) => { if (val !== null) for (let k = 0; k < count; k++) y[layerAt(k) + 31] = val; } }));
      if (lfo?.rate !== undefined) s(30, fromUnit(lfo.rate), 'LFO speed', 1);
      if (c?.pitch?.lfo1) s(33, 64 + 63 * both(c.pitch.lfo1), 'Pitch by the LFO', 1); if (f.lfo1) s(34, 64 + 15 * both(f.lfo1), 'Filter by the LFO'); if (a.lfo1) s(32, 64 + 31 * both(a.lfo1), 'Level by the LFO');
      s(13, 0); s(14, 0); s(15, 0);
    }
    r.approximated.push('Cutoff, resonance and envelopes: offsets to what the voice has');
    if (f.keyTrack) r.dropped.push('Filter key follow');
    if (c?.mix?.ring || c?.mix?.crossMod || list.some((o) => o.sync)) r.dropped.push('Ring modulation, cross modulation and sync');
    if (c?.pitch?.envDepth) r.dropped.push('Pitch envelope'); if (c?.lfo?.length > 1) r.dropped.push('LFO 2'); if (c?.arpeggio?.on) r.dropped.push('Arpeggio');
    let used = false;
    for (const [k, e] of Object.entries(c?.effects || {})) {
      if (!e || !((e.level ?? 0) > 0)) continue;
      const kind = effectKind(e.type || k), slot = { reverb: 'reverb', chorus: 'chorus' }[kind], pick = (s) => { const l = typeOptions(s).filter(([n]) => n); return l.find(([, t]) => t === e.type) ?? l.find(([, t]) => effectKind(t) === kind); }, send = { reverb: 14, chorus: 13 }[slot];
      const hit = pick(slot && !d[layerAt(0) + send] ? slot : 'variation');
      if (slot && hit && !d[layerAt(0) + send]) { writeValue(d, fxAt + (slot === 'reverb' ? 0 : 2), 1, hit[0]); for (let l = 0; l < count; l++) d[layerAt(l) + send] = fromUnit(e.level); r.approximated.push(`Effect ${e.type || k}: ${hit[1]}`); continue; }
      if (!hit || used) { r.dropped.push(`Effect ${e.type || k}`); continue; }
      used = true; writeValue(d, fxAt + 4, 1, hit[0]); startEffect(d); for (let l = 0; l < count; l++) d[layerAt(l) + 15] = 127; r.approximated.push(`Effect ${e.type || k}: ${hit[1]} with its start values`);
    }
    return { data: d, report: tidy(r), choices };
  }
  return { category, toCommon, fromCommon };
}
