// FS1R voices and performances <-> the shared synth model (core/mainlib/common.js).
// A voice goes to another FS1R whole. A six-operator DX voice comes over as the FS1R's own OS converts it, and an FS1R voice whose algorithm
// is one of those 32 goes to the DX editors as a DX voice (what a DX lacks is reported). A sound of another instrument becomes one operator
// for each oscillator (the waveform by its spectrum), noise an unvoiced operator, with the voice's filter.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { categoryFromName } from '../../core/mainlib/categories.js';
import { tidy, clamp, hashBytes, effectKind } from './translate-helpers.js';
import { dxTranslator, FAMILY as DX_FAMILY, adsrToEg, nearestRatio } from './yamaha-dx-translate.js';
import { VOICE_SIZE as DX_SIZE, OPON, NAME } from './yamaha-dx-voice.js';
import * as D from './yamaha-fs1r-data.js';
import * as F from './yamaha-fs1r-format.js';
import { fromDx, toDx, egTimes, fixedOf } from './yamaha-fs1r-dx.js';

export const FAMILY = 'yamaha-fs1r';
const unit = (x) => Math.max(0, Math.min(1, x || 0)), both = (x) => Math.max(-1, Math.min(1, x || 0));
const LFO = ['triangle', 'saw-down', 'saw', 'square', 'sine', 'sample-hold'], LFO_FROM = { triangle: 0, 'saw-down': 1, saw: 2, 'saw-up': 2, square: 3, sine: 4, 'sample-hold': 5, random: 5, noise: 5 };
const FILTER = [['lpf', 24], ['lpf', 18], ['lpf', 12], ['hpf', 12], ['bpf', 12], ['bpf', 12]];
const CATEGORY = [null, 'ac-piano', 'mallet', 'organ', 'ac-guitar', 'bass', 'strings', 'strings', 'ac-brass', 'sax', 'flute', 'hard-lead', 'soft-pad', 'synth-fx', 'ethnic', 'percussion', 'sound-fx', 'drums', 'other-synth', 'vox', 'combination', 'other-synth', 'beat-groove'];
const OF_CATEGORY = [[/bass/, 5], [/lead/, 11], [/pad/, 12], [/vox|voice|choir/, 19], [/string|orchestra/, 6], [/brass/, 8], [/sax|wind/, 9], [/flute/, 10], [/organ|accordion/, 3], [/guitar/, 4], [/piano|key/, 1], [/bell|mallet/, 2], [/drum/, 17], [/percussion/, 15], [/beat|groove/, 22], [/sound-fx|hit/, 16], [/fx/, 13], [/ethnic|plucked/, 14], [/combination/, 20], [/synth/, 18]];
const categoryNumber = (id) => OF_CATEGORY.find(([re]) => re.test(id ?? ''))?.[1] ?? 0;
const categoryOf = (d, name) => CATEGORY[d[F.CATEGORY]] || categoryFromName(name)?.id || 'other-synth';
export const category = (d) => categoryOf(d, F.voiceName(d)), perfCategory = (d) => categoryOf(d, F.perfName(d));

const DX7 = dxTranslator({ model: 'DX7', init: () => { const v = new Uint8Array(DX_SIZE); v.fill(32, NAME, NAME + 10); v[OPON] = 63; return v; } });
const carriersOf = (d) => D.ALGORITHMS[d[F.ALGORITHM]].carriers.map((o) => o - 1);

// ------------------------------------------------------------------ voices
export function toCommon(d) {
  const ops = Array.from({ length: 8 }, (_, o) => F.op(o)), sound = (o) => d[ops[o] + 0x16], carriers = carriersOf(d).filter((o) => sound(o)).sort((a, b) => sound(b) - sound(a));
  const time = (t) => unit(t / 99), env = (l, t) => ({ attack: time(d[t]), decay: time(Math.max(d[t + 1], d[t + 2])), sustain: d[l + 2] / 99, release: time(d[t + 3]) });
  const osc = carriers.sort((a, b) => a - b).map((o) => {
    const at = ops[o], form = d[at + 4] & 7, fixed = (d[at + 5] & 64) || form === 7, semis = fixed ? 0 : 12 * Math.log2(F.ratio(d[at + 1], d[at + 2])) + (d[at] & 63) - 24, coarse = Math.round(semis);
    return { wave: ['sine', 'saw', 'saw', 'square', 'square', 'fm', 'fm', 'fm'][form], coarse, fine: Math.round(100 * (semis - coarse) + 1.5 * (d[at + 7] - 15)), level: sound(o) / 99, ...(fixed ? { fixedHz: F.fixedHz(d[at + 1], d[at + 2]) } : {}) };
  });
  const noise = Math.max(...ops.map((at) => d[at + 0x2e]));
  if (noise) osc.push({ wave: 'noise', level: noise / 99 });
  const loud = carriers.reduce((a, b) => (sound(b) > sound(a) ? b : a), carriers[0] ?? 0), at = ops[loud], sens = (off, shift, m) => Math.max(0, ...carriers.map((o) => (d[ops[o] + off] >> shift) & m));
  const [type, slope] = FILTER[d[0x54]], fifty = (a) => (d[a] - 50) / 50, shift = d[0x1e] - 24, octave = Math.max(-2, Math.min(2, Math.round(shift / 12)));
  osc.forEach((x) => { if (x.coarse !== undefined) x.coarse += shift - 12 * octave; });
  const dx = toDx(d), whole = { voice: toBase64(d), match: hashBytes(d.subarray(F.CATEGORY + 2)) };
  return {
    model: COMMON_MODEL, kind: 'patch', name: F.voiceName(d), voice: { octave }, osc,
    filter: { type, slope, cutoff: d[0x57] / 127, resonance: unit((d[0x55] - 16) / 100), keyTrack: both((d[0x5b] - 64) / 63), envDepth: both((d[0x64] - 64) / 63), lfo1: d[0x59] / 99, lfo2: d[0x5a] / 99, env: { attack: time(d[0x69]), decay: time(Math.max(d[0x6a], d[0x6b])), sustain: unit((d[0x68]) / 100), release: time(d[0x6c]) } },
    amp: { level: sound(loud) / 99, lfo1: (d[0x16] / 99) * (sens(0x21, 4, 7) / 7), env: env(at + 0x0c, at + 0x10) },
    lfo: [{ wave: LFO[d[0x10]] ?? 'triangle', rate: d[0x11] / 99, fade: d[0x12] / 99 }, { wave: LFO[d[0x18]] ?? 'triangle', rate: d[0x19] / 127 }],
    pitch: { lfo1: (d[0x15] / 99) * (sens(0x1f, 0, 7) / 7), envDepth: both([0x1f, 0x20, 0x21, 0x3e].map(fifty).reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a))), env: { attack: time(d[0x23]), decay: time(d[0x24]) } },
    velocity: { on: sens(0x21, 0, 15) > 7, depths: { amp: Math.max(0, sens(0x21, 0, 15) - 7) / 7 } },
    // read by the DX editors too
    extra: dx ? { family: DX_FAMILY, model: 'FS1R', ops: 6, algorithm: dx.data[134] + 1, vced: toBase64(dx.data), approximated: dx.approximated, dropped: [...dx.dropped, 'the filter and the second LFO'], fs1r: whole.voice, match: whole.match } : { family: FAMILY, model: 'FS1R', ...whole },
  };
}

export function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra, own = x?.family === FAMILY ? x.voice : x?.family === DX_FAMILY ? x.fs1r : null, mine = own ? fromBase64(own) : null;
  if (mine?.length === F.VOICE_SIZE) { r.mapped.push('the whole voice'); return { data: Uint8Array.from(mine), report: r }; }
  if (x?.family === DX_FAMILY && (x.vced || x.vced4)) {
    const { data, report } = DX7.fromCommon(c, null);
    report.mapped = ['the operators, algorithm, envelopes, LFO and pitch EG, as the FS1R converts a DX7 voice'];
    const d = fromDx(data), name = typeof c.name === 'string' && c.name ? c.name : base?.length === F.VOICE_SIZE && !F.voiceName(d).trim() ? F.voiceName(base) : null;
    if (name) F.setVoiceName(d, name);
    d[F.CATEGORY] = categoryNumber(categoryFromName(F.voiceName(d))?.id);
    return { data: d, report: tidy(report) };
  }
  return { data: build(c, base, r), report: tidy(r) };
}

/** A sound of another family: an operator for each oscillator, side by side. */
function build(c, base, r) {
  const d = F.voiceInit(), list = (c?.osc || []).filter((o) => o && o.on !== false), amp = adsrToEg(c?.amp?.env), depth = both(c?.velocity?.depths?.amp ?? (c?.velocity?.on ? 0.4 : 0));
  if (base?.length === F.VOICE_SIZE) F.setVoiceName(d, F.voiceName(base));
  if (typeof c?.name === 'string' && c.name) F.setVoiceName(d, c.name);
  d[F.CATEGORY] = categoryNumber(categoryFromName(F.voiceName(d))?.id);
  if (!list.length) list.push({ wave: 'saw' });
  if (list.length > 8) r.dropped.push(`${list.length - 8} oscillator(s) beyond 8`);
  const am = Math.abs(c?.amp?.lfo1 || 0), pm = Math.abs(c?.pitch?.lfo1 || 0), bal = both(c?.mix?.balance);
  const share = (o, i) => Math.round(99 - 40 * (1 - unit((o.level ?? 1) * (i === 0 ? 1 - Math.max(0, bal) : i === 1 ? 1 + Math.min(0, bal) : 1))));
  d[F.op(0) + 0x16] = 0;
  list.slice(0, 8).forEach((o, i) => {
    const at = F.op(i), wave = String(o.wave || 'saw'), level = (o.level ?? 1) > 0 ? share(o, i) : 0, noise = /noise/.test(wave), form = wave === 'sine' ? 0 : wave === 'triangle' ? 4 : /square|pulse/.test(wave) ? 3 : 1;
    const env = (l, t, lv) => { d.set(amp.l, at + l); d.set(egTimes(amp.r, lv, 0), at + t); };
    if (noise) { d[at + 0x2e] = level; d[at + 0x24] = 17; d[at + 0x27] = 99; env(0x30, 0x34, level); d[at + 0x3c] = (Math.round(am * 7) << 4) | clamp(7 + 7 * depth, 0, 14); r.approximated.push(`Oscillator ${i + 1}: noise as an unvoiced operator`); return; }
    const semis = (o.coarse === 'wide-' ? -24 : o.coarse === 'wide+' ? 24 : Number(o.coarse) || 0) + (Number(o.fine) || 0) / 100, ratio = nearestRatio(2 ** (clamp(100 * semis, -1200, 5900) / 1200));
    d[at + 4] = 56 | form; d[at + 1] = ratio.coarse; d[at + 2] = ratio.fine; d[at + 7] = 15; d[at + 0x16] = level; env(0x0c, 0x10, level);
    if (o.fixedHz) { [d[at + 1], d[at + 2]] = fixedOf(o.fixedHz); d[at + 5] |= 0x40; }
    d[at + 0x1f] = 56 | Math.round(7 * pm); d[at + 0x21] = (Math.round(am * 7) << 4) | clamp(7 + 7 * depth, 0, 14); d[at + 0x22] = 7;
    if (!['sine', 'saw', 'square'].includes(wave)) r.approximated.push(`Oscillator ${i + 1} wave "${wave}": ${F.FORMS[form]}`);
    if (o.pulseWidth !== undefined || o.pwmDepth) r.dropped.push('Pulse width');
    if (o.sync) r.dropped.push(`Oscillator ${i + 1} sync`);
  });
  r.mapped.push('Oscillator pitches and levels'); r.approximated.push('Oscillator waves by their harmonics');
  if (c?.amp?.env) r.mapped.push('Amp envelope');
  if (depth) r.mapped.push('Velocity to level');
  const put = (at, v, what) => { d[at] = Math.round(v); if (what) r.mapped.push(what); }, f = c?.filter || {}, t99 = (x) => 99 * unit(x);
  put(0x57, 127, null); put(0x55, 16, null);
  if (f.type || f.slope) { const k = F.VOICE_PARAMS && [0, 1, 2, 3, 4].filter((i) => FILTER[i][0] === (f.type || 'lpf')).sort((a, b) => Math.abs(FILTER[a][1] - (f.slope ?? 24)) - Math.abs(FILTER[b][1] - (f.slope ?? 24)))[0] || 0; put(0x54, k, 'Filter type'); if (f.type && FILTER[k][0] !== f.type) r.approximated.push(`Filter ${f.type} as a low pass`); else if (f.slope && FILTER[k][1] !== f.slope) r.approximated.push(`${f.slope} dB slope as ${FILTER[k][1]} dB`); }
  if (f.cutoff !== undefined) put(0x57, 127 * unit(f.cutoff), 'Cutoff');
  if (f.resonance !== undefined) put(0x55, 16 + 100 * unit(f.resonance), 'Resonance');
  if (f.keyTrack !== undefined) put(0x5b, 64 + 63 * both(f.keyTrack), 'Filter key track');
  put(0x64, 64 + 63 * both(f.envDepth), f.envDepth !== undefined ? 'Filter EG depth' : null);
  if (f.env) { const e = f.env; d.set([100, 50 + 50 * unit(e.sustain ?? 1), 50 + 50 * unit(e.sustain ?? 1)].map(Math.round), 0x66); d[0x65] = 50; [e.attack, e.decay, e.decay, e.release].forEach((v, i) => put(0x69 + i, t99(v), 'Filter EG')); }
  if (f.lfo1) put(0x59, t99(Math.abs(f.lfo1)), 'Filter by LFO 1');
  if (f.lfo2) put(0x5a, t99(Math.abs(f.lfo2)), 'Filter by LFO 2');
  if (Object.keys(f).length) r.approximated.push('The filter sounds only in a part whose Filter is on');
  const [l1, l2] = c?.lfo || [];
  if (l1) { put(0x10, LFO_FROM[l1.wave] ?? 0, 'LFO 1'); put(0x11, t99(l1.rate ?? 0.35)); put(0x12, t99(l1.fade)); }
  if (l2) { put(0x18, LFO_FROM[l2.wave] ?? 0, 'LFO 2'); put(0x19, 127 * unit(l2.rate ?? 0.35)); }
  if (pm) put(0x15, t99(pm), 'Pitch by LFO 1');
  if (am) put(0x16, t99(am), 'Level by LFO 1');
  if (c?.pitch?.envDepth) { put(0x20, 50 + 50 * both(c.pitch.envDepth), 'Pitch EG'); put(0x23, t99(c.pitch.env?.attack)); put(0x24, t99(c.pitch.env?.decay ?? 0.3)); }
  if (c?.pitch?.lfo2 || c?.amp?.lfo2) r.dropped.push('LFO 2 on pitch or level');
  put(0x1e, 24 + 12 * clamp(c?.voice?.octave || 0, -2, 2));
  if (c?.mix?.ring || c?.mix?.crossMod) r.dropped.push('Ring and cross modulation');
  if (c?.voice?.mode && c.voice.mode !== 'poly') r.dropped.push(`${c.voice.mode} (a setting of the part)`);
  if (c?.voice?.portamento?.on) r.dropped.push('Portamento (a setting of the part)');
  if (Object.values(c?.effects || {}).some((e) => e?.level)) r.dropped.push('Effects (they belong to the performance)');
  if (Object.keys(c?.controller?.depths || {}).length) r.dropped.push('Controller depths');
  return d;
}

// ------------------------------------------------------------------ performances
export function perfToCommon(d) {
  const effects = {}, add = (key, types, typeAt, level) => { const name = types[d[typeAt]][0]; if (d[typeAt] && level) effects[key] = { type: name, level: level / 127 }; };
  add('reverb', D.REVERBS, F.REVERB, d[0xaa]); add('modulation', D.VARIATIONS, F.VARIATION, d[0xad]);
  return {
    model: COMMON_MODEL, kind: 'performance', name: F.perfName(d), keyMode: 'multi',
    parts: [0, 1, 2, 3].map((i) => { const at = F.part(i), ch = d[at + 4]; return { on: d[at + 1] > 0 && ch !== 127, channel: ch < 16 ? ch : 0, level: d[at + 0x0b] / 127, transpose: d[at + 8] - 24, low: d[at + 0x0f], high: d[at + 0x10], pan: both(((d[at + 0x0e] || 64) - 64) / 63) }; }),
    effects, extra: { family: FAMILY, model: 'FS1R', performance: toBase64(d), match: hashBytes(d.subarray(F.CATEGORY + 2)) },
  };
}
export function perfFromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.performance ? fromBase64(c.extra.performance) : null;
  if (mine?.length === F.PERF_SIZE) { r.mapped.push('the whole performance'); return { data: Uint8Array.from(mine), report: r }; }
  const d = base?.length === F.PERF_SIZE ? Uint8Array.from(base) : F.performanceInit(), parts = (c?.parts || []).filter((p) => p && p.on !== false);
  if (typeof c?.name === 'string' && c.name) F.setPerfName(d, c.name);
  for (let i = 0; i < 4 && parts.length; i++) {
    const p = parts[i], at = F.part(i);
    if (!p) { d[at + 4] = 127; continue; }
    d[at + 1] ||= 1;
    d[at + 4] = Number.isInteger(p.channel) ? clamp(p.channel, 0, 15) : 16; d[at + 3] = 127;
    d[at + 0x0b] = clamp(127 * unit(p.level ?? 0.8), 0, 127); d[at + 8] = 24 + clamp(p.transpose || 0, -24, 24); d[at + 0x0f] = clamp(p.low ?? 0, 0, 127); d[at + 0x10] = clamp(p.high ?? 127, 0, 127);
    d[at + 0x0e] = 64 + clamp(63 * both(p.pan), -63, 63);
  }
  if (parts.length) { r.mapped.push('Parts: channel, level, transpose, key range, pan'); r.approximated.push('The parts keep their voices here: choose them'); }
  if (parts.length > 4) r.dropped.push(`${parts.length - 4} part(s) beyond 4`);
  for (const [k, e] of Object.entries(c?.effects || {})) {
    if (!e?.level) continue;
    const kind = `${k} ${e.type || ''} ${effectKind(e.type || k)}`.toLowerCase(), vari = [[/delay|echo/, 20], [/phas/, 5], [/flang/, 3], [/rotary/, 8], [/trem/, 9], [/pan/, 10], [/overdrive/, 18], [/dist/, 17], [/wah/, 11], [/compress/, 16], [/chorus|ensemble/, 1]].find(([re]) => re.test(kind))?.[1];
    if (/reverb|hall|room|plate|stage/.test(kind)) { d[F.REVERB] = /plate/.test(kind) ? 8 : /room/.test(kind) ? 3 : /stage/.test(kind) ? 6 : 1; F.effectStart(d, F.REVERB); d[0xaa] = clamp(127 * unit(e.level), 0, 127); d[F.part(0) + 0x13] ||= 40; } else if (vari) { d[F.VARIATION] = vari; F.effectStart(d, F.VARIATION); d[0xad] = clamp(127 * unit(e.level), 0, 127); d[F.part(0) + 0x12] ||= 64; } else { r.dropped.push(`Effect ${e.type || k}`); continue; }
    r.approximated.push(`Effect ${e.type || k}: middle values of the type`);
  }
  return { data: d, report: tidy(r) };
}
