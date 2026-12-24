// AN1x voices <-> the shared synth model (core/mainlib/common.js).
// A voice holds two complete sounds (scenes). The model takes the scene that plays (Scene Control: scene 1); a sound from another
// instrument goes into both scenes. Oscillator sync lives inside VCO1 here. The whole voice goes along for another AN1x.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { categoryFromName } from '../../core/mainlib/categories.js';
import { paramIO, tidy, clamp, optionFeatures, placeFeatureReported, effectKind, hashBytes } from './translate-helpers.js';
import * as D from './yamaha-an1x-data.js';
import * as F from './yamaha-an1x-format.js';

const FAMILY = 'yamaha-an1x', ID = 'yamaha-an1x';
const WAVES = [[0, 'Saw'], [1, 'Square']], LFO = [[0, 'Sine'], [5, 'Triangle'], [10, 'Square'], [13, 'Saw'], [17, 'Sample & Hold']];
const LFO_ID = (w) => (w < 5 ? 'sine' : w < 10 ? 'triangle' : w < 13 ? 'square' : w < 17 ? 'saw' : 'sample-hold');
const FILTER = [['lpf', 24], ['lpf', 18], ['lpf', 12], ['bpf', 12], ['hpf', 12], ['bpf', 12]];
const CATEGORY = [null, 'ac-piano', 'mallet', 'organ', 'ac-guitar', 'bass', 'strings', 'strings', 'ac-brass', 'sax', 'flute', 'hard-lead', 'soft-pad', 'synth-fx', 'ethnic', 'percussion', 'sound-fx', 'drums', 'other-synth', 'vox', 'combination', 'other-synth', 'beat-groove'];
const OF_CATEGORY = [[/bass/, 5], [/lead/, 11], [/pad/, 12], [/vox|voice|choir/, 19], [/string|orchestra/, 6], [/brass/, 8], [/sax|wind/, 9], [/flute/, 10], [/organ|accordion/, 3], [/guitar/, 4], [/piano|key/, 1], [/bell|mallet/, 2], [/drum/, 17], [/percussion/, 15], [/beat|groove/, 22], [/sound-fx|hit/, 16], [/fx/, 13], [/ethnic|plucked/, 14], [/combination/, 20], [/synth/, 18]];
const unit = (x) => Math.max(0, Math.min(1, x || 0)), both = (x) => Math.max(-1, Math.min(1, x || 0));
const categoryNumber = (id) => OF_CATEGORY.find(([re]) => re.test(id ?? ''))?.[1] ?? 0;
const { get } = paramIO(F.VOICE_PARAMS);

export const category = (d) => CATEGORY[d[F.CATEGORY]] || categoryFromName(F.nameOf(d))?.id || 'other-synth';

export function toCommon(d) {
  const s = d[F.SCENE_SELECT] === 2 ? 2 : 1, g = (o) => get(d, `s${s}_${o.toString(16).padStart(2, '0')}`), sync = g(0x0f) > 0;
  const env = (o) => ({ attack: g(o) / 127, decay: g(o + 1) / 127, sustain: g(o + 2) / 127, release: g(o + 3) / 127 });
  const osc = (o, level, isSync) => {
    const w = g(o), square = w === 1;
    return { on: level > 0, wave: square ? 'square' : 'saw', coarse: g(o + 1), fine: g(o + 2), ...(square ? { pulseWidth: g(o + 4) / 128 } : {}), pwmDepth: g(o + 6) > 2 ? Math.abs(g(o + 5)) / 64 : 0, ...(isSync ? { sync: true } : {}) };
  };
  const v1 = g(0x29), v2 = g(0x2a), wet = d[F.SCENE[s - 1] + 0x42], effects = {};
  if (wet > 1) effects.modulation = { type: D.VARIATIONS[d[F.VARI]]?.[0] ?? 'Chorus 1', level: unit(wet / 127) };
  if (d[0x31]) effects.delay = { type: D.DELAYS[d[F.DELAY]]?.[0] ?? 'Delay', level: d[0x31] / 127 };
  if (d[0x41]) effects.reverb = { type: D.REVERBS[d[F.REVERB]]?.[0] ?? 'Hall 1', level: d[0x41] / 127 };
  const [type, slope] = FILTER[g(0x32)] ?? FILTER[0];
  return {
    model: COMMON_MODEL, kind: 'patch', name: F.nameOf(d),
    voice: { mode: ['poly', 'mono', 'legato'][g(0)] === 'poly' && d[F.LAYER] & 1 ? 'unison' : ['poly', 'mono', 'legato'][g(0)], portamento: { on: d[0x13] === 1, time: g(7) / 127 }, bendUp: Math.abs(g(1)), bendDown: Math.abs(g(2)), unisonDetune: d[0x0f] },
    osc: [osc(0x17, v1, sync), osc(0x20, v2, false)],
    mix: { balance: v1 + v2 ? (v2 - v1) / Math.max(v1, v2) : 0, ring: g(0x2b) / 127, crossMod: Math.abs(g(0x14)) / 64 },
    pitch: { lfo1: both(g(0x1e) / 127), envDepth: both(g(4) / 63), env: { attack: 0, decay: unit((g(3) + 64) / 127) }, target: ['osc1', 'osc2', 'osc1+2'][g(5) - 1] ?? 'osc1+2' },
    filter: { type, slope, cutoff: g(0x33) / 127, resonance: unit(g(0x34) / 102), keyTrack: both(g(0x38) / 63), envDepth: both(g(0x35) / 127), lfo1: both(g(0x39) / 63), env: env(0x2d) },
    amp: { level: g(0x3f) / 127, lfo1: both(g(0x41) / 63), env: env(0x3a) },
    lfo: [{ wave: LFO_ID(g(9)), rate: (g(0x0a) - 1) / 255, fade: g(0x0c) / 127 }, { wave: 'triangle', rate: (g(0x0d) - 1) / 255 }],
    effects, velocity: { on: g(0x40) !== 0 || g(0x37) !== 0, depths: {} },
    extra: { family: FAMILY, model: ID, voice: toBase64(d), match: hashBytes(d.subarray(F.CATEGORY + 1)), otherScene: d[F.LAYER] > 1 || d[F.SCENE_SELECT] === 3 },
  };
}

export function fromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.voice ? fromBase64(c.extra.voice) : null;
  if (mine?.length === F.VOICE_SIZE) { r.mapped.push('the whole voice'); return { data: Uint8Array.from(mine), report: r }; }
  const d = F.voiceInit(), choices = [], { set } = paramIO(F.VOICE_PARAMS, r);
  if (base?.length === F.VOICE_SIZE) F.setName(d, F.nameOf(base));
  if (typeof c?.name === 'string' && c.name) F.setName(d, c.name);
  d[F.CATEGORY] = categoryNumber(categoryFromName(F.nameOf(d))?.id);
  const s = (o, v, what) => set(d, `s1_${o.toString(16).padStart(2, '0')}`, v, what);
  const v = c?.voice || {}, list = c?.osc || [], octave = 12 * (v.octave || 0);
  if (v.mode) s(0, v.mode === 'mono' ? 1 : v.mode === 'legato' ? 2 : 0, 'Poly mode');
  if (v.mode === 'unison') { set(d, 'layer', 1, 'Unison'); set(d, 'det', clamp(v.unisonDetune ?? 6, 1, 32)); }
  if (v.portamento) { set(d, 'porta', v.portamento.on ? 1 : 0, 'Portamento'); s(7, unit(v.portamento.time) * 127); }
  if (v.bendUp !== undefined) s(1, clamp(Math.abs(v.bendUp), 0, 24), 'Pitch bend');
  if (v.bendDown !== undefined) s(2, -clamp(Math.abs(v.bendDown), 0, 24));
  // oscillators
  const feats = optionFeatures('osc-wave', WAVES, ID), bal = both(c?.mix?.balance), on = (i) => list[i] && list[i].on !== false;
  if (list.some((x) => x?.on !== false && x?.sync)) { s(0x0f, 1, 'Sync'); r.approximated.push('Sync: inside VCO1, with its own Sync Pitch'); }
  [0x17, 0x20].forEach((o, i) => {
    const x = list[i], level = 0x29 + i, share = 127 * (i ? 1 + Math.min(0, bal) : 1 - Math.max(0, bal));
    if (!on(i)) { if (list.length) s(level, 0, `VCO${i + 1} off`); return; }
    const name = String(x.wave || 'saw');
    if (/noise/.test(name)) { s(0x2c, share, `Oscillator ${i + 1}: the noise source`); s(level, 0); return; }
    const place = (y, val) => { if (val !== null) for (const at of F.SCENE) y[at + o] = val; };
    const w = placeFeatureReported(r, choices, `VCO${i + 1} wave`, 'osc-wave', name === 'pulse' ? 'square' : name, feats, 'saw', { apply: place });
    s(o, w); s(level, share);
    const semi = (typeof x.coarse === 'number' ? x.coarse : x.coarse === 'wide+' ? 24 : x.coarse === 'wide-' ? -24 : 0) + octave;
    s(o + 1, clamp(semi, -64, 63), `VCO${i + 1} pitch`); s(o + 2, clamp(x.fine || 0, -50, 50));
    if (Math.abs(x.fine || 0) > 50) r.approximated.push(`VCO${i + 1}: 50 cents at most`);
    if (w === 1 && x.pulseWidth !== undefined) s(o + 4, unit(x.pulseWidth) * 128, 'Pulse width');
    if (x.pwmDepth) { s(o + 5, unit(x.pwmDepth) * 63, 'PWM'); s(o + 6, 4); }
    if (/^(rom|sample):/.test(name)) r.approximated.push(`Oscillator ${i + 1}: a sampled wave as an analog one`);
  });
  if (list.length > 2) r.dropped.push(`${list.length - 2} oscillator(s) beyond 2`);
  if (c?.mix?.ring) s(0x2b, unit(c.mix.ring) * 127, 'Ring modulator');
  if (c?.mix?.crossMod) s(0x14, unit(c.mix.crossMod) * 63, 'FM (VCO2 to VCO1)');
  // pitch, filter, amplifier
  const ph = c?.pitch || {}, f = c?.filter || {}, a = c?.amp || {}, which = ph.target === 'osc1' ? 1 : ph.target === 'osc2' ? 2 : 3;
  if (ph.envDepth) { s(4, both(ph.envDepth) * 63, 'Pitch EG'); s(3, unit(ph.env?.decay) * 127 - 64); s(5, which); if (ph.env?.attack > 0.02) r.dropped.push('Pitch envelope attack'); }
  if (ph.lfo1) { if (which & 1) s(0x1e, both(ph.lfo1) * 127, 'Pitch by LFO1'); if (which & 2) s(0x27, both(ph.lfo1) * 127, 'Pitch by LFO1'); }
  const want = [0, 1, 2, 3, 4].filter((k) => FILTER[k][0] === (f.type || 'lpf')).sort((x, y) => Math.abs(FILTER[x][1] - (f.slope ?? 24)) - Math.abs(FILTER[y][1] - (f.slope ?? 24)))[0] ?? 0;
  s(0x32, want, 'Filter type');
  if (f.type && f.type !== FILTER[want][0]) r.approximated.push(`Filter ${f.type} → low pass`); else if (f.slope && f.slope !== FILTER[want][1]) r.approximated.push(`${f.slope} dB slope → ${FILTER[want][1]} dB`);
  if (f.cutoff !== undefined) s(0x33, unit(f.cutoff) * 127, 'Cutoff');
  if (f.resonance !== undefined) s(0x34, unit(f.resonance) * 102, 'Resonance');
  if (f.keyTrack !== undefined) s(0x38, clamp(both(f.keyTrack) * 63, -32, 63), 'Filter key track');
  s(0x35, both(f.envDepth) * 127, f.envDepth !== undefined ? 'Filter EG depth' : undefined);
  if (f.lfo1) s(0x39, both(f.lfo1) * 63, 'Filter by LFO1');
  if (a.lfo1) s(0x41, both(a.lfo1) * 63, 'Level by LFO1');
  if (a.level !== undefined) s(0x3f, unit(a.level) * 127, 'Volume');
  const eg = (e, o, what) => { if (e) ['attack', 'decay', 'sustain', 'release'].forEach((k, i) => { if (e[k] !== undefined) s(o + i, unit(e[k]) * 127, what); }); };
  eg(f.env, 0x2d, 'Filter EG'); eg(a.env, 0x3a, 'Amp EG');
  // LFOs: LFO2 is a triangle that moves pulse widths, sync and FM only
  const [l1, l2] = c?.lfo || [], lf = optionFeatures('lfo-wave', LFO, ID);
  if (l1?.wave) s(9, placeFeatureReported(r, choices, 'LFO1 wave', 'lfo-wave', l1.wave, lf, 'triangle', { apply: (y, val) => { if (val !== null) for (const at of F.SCENE) y[at + 9] = val; } }));
  if (l1?.rate !== undefined) s(0x0a, 1 + unit(l1.rate) * 255, 'LFO1 speed');
  if (l1?.fade) s(0x0c, unit(l1.fade) * 127, 'LFO1 delay');
  if (l2?.rate !== undefined) s(0x0d, 1 + unit(l2.rate) * 255, 'LFO2 speed');
  if (ph.lfo2 || f.lfo2 || a.lfo2) r.dropped.push('LFO2 on pitch, filter or level');
  // effects: the start values of the type
  let wet = 1;
  for (const [k, e] of Object.entries(c?.effects || {})) {
    if (!e || !((e.level ?? 0) > 0)) continue;
    const what = `${k} ${e.type || ''} ${effectKind(e.type || k)}`.toLowerCase(), level = unit(e.level) * 127;
    const vari = [[/phas/, 4], [/flang/, 2], [/rotary/, 6], [/pan/, 5], [/overdrive/, 12], [/dist/, 11], [/wah/, 10], [/pitch/, 7], [/compress/, 9], [/chorus|ensemble/, 0]].find(([re]) => re.test(what))?.[1];
    if (/reverb|hall|room|plate|stage/.test(what)) { set(d, 'rtype', /plate/.test(what) ? 7 : /room/.test(what) ? 3 : /stage/.test(what) ? 5 : 0); F.effectStart(d, F.REVERB); set(d, 'rret', level); } else if (/delay|echo/.test(what)) { set(d, 'dtype', /echo/.test(what) ? 2 : 0); F.effectStart(d, F.DELAY); set(d, 'dret', level); } else if (vari !== undefined && wet === 1) { set(d, 'vtype', vari); F.effectStart(d, F.VARI); wet = Math.max(2, Math.round(level)); } else { r.dropped.push(`Effect ${e.type || k}`); continue; }
    r.approximated.push(`Effect ${e.type || k}: start values of the type`);
  }
  set(d, 's1wet', wet);
  if (Object.keys(c?.velocity?.depths || {}).length) r.dropped.push('Velocity depths');
  if (Object.keys(c?.controller?.depths || {}).length) r.dropped.push('Controller depths');
  if (c?.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone');
  d.set(d.slice(F.SCENE[0], F.SCENE[1]), F.SCENE[1]); // the same sound in both scenes
  return { data: d, report: tidy(r), choices };
}
