// Yamaha reface CP and reface YC <-> the shared synth model (core/mainlib/common.js). The CP: a sampled keyboard by its
// name, then the effects of the panel. The YC: nine partials at the pitches of the drawbars. Between two of the same
// unit a sound comes back exactly from `extra`.

import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy } from './translate-helpers.js';
import { TONE as CP, PANNED } from './yamaha-reface-cp-tone.js';
import { TONE as YC, BAR } from './yamaha-reface-yc-tone.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const octaveOf = (v) => 64 + Math.max(-2, Math.min(2, Math.round(v)));
const own = (family, T, d) => ({ family, model: T === CP ? 'reface CP' : 'reface YC', tone: toBase64(Uint8Array.from(d.subarray(0, T.size))) });
const wavesOf = (c) => (c?.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0);
const flat = { attack: 0, decay: 0, sustain: 1, release: 0 };

/** What both have in common: the exact sound, or a start with the level, the octave and what neither unit has. */
function begin(c, base, family, T, name) {
  const report = emptyReport(), d = T.init(), x = c?.extra;
  if (x?.family === family && x.tone) { d.set(fromBase64(x.tone).subarray(0, T.size)); report.mapped.push('every setting of the panel'); return { data: d, report, done: true }; }
  if (base) d[0] = base[0];
  if (num(c?.amp?.level)) { d[0] = fromUnit(c.amp.level); report.mapped.push('the volume'); }
  if (num(c?.voice?.octave)) { d[1] = octaveOf(c.voice.octave); if (c.voice.octave) report.mapped.push('the octave'); }
  if (c?.voice?.mode && c.voice.mode !== 'poly') report.dropped.push('mono and unison (always polyphonic)');
  if (c?.voice?.portamento?.on) report.dropped.push('portamento');
  if (c?.filter && (num(c.filter.cutoff) ? c.filter.cutoff < 0.97 : c.filter.envDepth)) report.dropped.push(`the filter (the ${name} has none)`);
  const e = c?.amp?.env;
  if (e && (e.attack > 0.05 || (e.sustain ?? 1) < 0.95 || e.release > 0.3)) report.dropped.push(`the envelopes (fixed on the ${name})`);
  if (c?.lfo?.length) report.dropped.push('the LFOs');
  return { data: d, report, done: false };
}
/** The effects of a sound by kind: put(kind, effect) -> true when the unit has it. */
function effects(c, report, put) {
  for (const [key, e] of Object.entries(c?.effects || {})) {
    if (!e || typeof e !== 'object' || (e.level ?? 0) <= 0) continue;
    const t = `${e.type || key}`.toLowerCase();
    const kind = /rotary|leslie/.test(t) ? 'rotary' : /wah/.test(t) ? 'wah' : /trem|pan/.test(t) ? 'tremolo' : /vibrato/.test(t) ? 'vibrato' : /phas/.test(t) ? 'phaser' : /chor|flang|ensemble/.test(t) ? 'chorus' : /reverb|hall|room|plate/.test(`${t} ${key}`) ? 'reverb' : /delay|echo/.test(`${t} ${key}`) ? 'delay' : /dist|drive|fuzz|amp/.test(`${t} ${key}`) ? 'drive' : t;
    if (put(kind, e, t)) (/flang|pan|ensemble/.test(t) ? report.approximated : report.mapped).push(`the effect ${t}`); else report.dropped.push(`the effect ${t}`);
  }
}

// ------------------------------------------------------------------ reface CP
const CP_WAVES = ['Rhodes Electric Piano 1', 'Rhodes Electric Piano 2', 'Wurlitzer Electric Piano', 'Clavinet', 'Toy Piano', 'CP-80 Electric Grand'];
const CP_RULES = [[/rhodes.*(2|mk ?ii|ii)\b/i, 1], [/clav|harpsi/i, 3], [/wur|\bwr\b/i, 2], [/toy|celest|music box|glock|kalimba/i, 4], [/(elec\w*|el\.?)\s*gr|cp-?\s*[78]0/i, 5], [/rhod|suitcase|\brd\b|stage|tine/i, 0], [/dx|fm|digi|\be\.?\s*p(ia)?no|elec\w*\s*p|\bep\b/i, 1], [/piano|grand|pno/i, 5]];

export function cpToCommon(d) {
  const drive = d[3], trem = d[4], cho = d[7], delay = d[10], type = d[2];
  return {
    model: COMMON_MODEL, kind: 'patch', voice: { mode: 'poly', octave: d[1] - 64 },
    osc: [{ on: true, wave: `rom:${CP_WAVES[type] ?? CP_WAVES[0]}`, coarse: 0, fine: 0, level: 1 }],
    amp: { level: unit(d[0]), pan: trem === 1 && PANNED.includes(type) ? 'auto' : 'off', env: { ...flat } },
    effects: {
      ...(drive ? { distortion: { type: 'overdrive', level: unit(drive) } } : {}),
      ...(trem ? { tremolo: { type: trem === 2 ? 'wah' : PANNED.includes(type) ? 'pan' : 'tremolo', level: unit(d[5]), rate: unit(d[6]) } } : {}),
      ...(cho ? { modulation: { type: cho === 2 ? 'phaser' : 'chorus', level: unit(d[8]), rate: unit(d[9]) } } : {}),
      ...(delay ? { delay: { type: delay === 2 ? 'analog delay' : 'delay', level: unit(d[11]), time: unit(d[12]) } } : {}),
      ...(d[13] ? { reverb: { type: 'reverb', level: unit(d[13]) } } : {}),
    },
    extra: own('yamaha-reface-cp', CP, d),
  };
}

export function cpFromCommon(c, base) {
  const { data: d, report, done } = begin(c, base, 'yamaha-reface-cp', CP, 'reface CP');
  if (done) return { data: d, report };
  d[13] = 0;
  const all = wavesOf(c), named = all.map((o) => [o, /^(rom|sample):/.test(o.wave || '') ? CP_RULES.find(([re]) => re.test(o.wave)) : null]), hit = named.find(([, r]) => r);
  d[2] = hit ? hit[1][1] : 0;
  const from = String((hit ?? named[0])?.[0].wave ?? 'the oscillators').replace(/^\w+:/, '');
  (hit && !/^\/piano/.test(String(hit[1][0])) ? report.mapped : report.approximated).push(`${from} as ${CP_WAVES[d[2]]}`);
  if (all.length > 1) report.dropped.push('the other oscillators');
  effects(c, report, (kind, e, t) => {
    const two = (at, n, time = e.rate) => { if (d[at]) return false; d[at] = n; d[at + 1] = fromUnit(e.level); d[at + 2] = fromUnit(time ?? 0.5); return true; };
    if (kind === 'drive') { d[3] = fromUnit(e.level); return true; }
    if (kind === 'reverb') { d[13] = fromUnit(e.level); return true; }
    if (kind === 'tremolo' || kind === 'wah') return two(4, kind === 'wah' ? 2 : 1);
    if (kind === 'chorus' || kind === 'phaser') return two(7, kind === 'phaser' ? 2 : 1);
    return kind === 'delay' && two(10, /analog|tape/.test(t) ? 2 : 1, e.time);
  });
  return { data: d, report: tidy(report) };
}

// ------------------------------------------------------------------ reface YC
const SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36], YC_WAVES = ['sine', 'square', 'saw', 'saw', 'square'], STOPPED = 1, SLOW = 2, FAST = 3;

export function ycToCommon(d) {
  const wave = YC_WAVES[d[2]] ?? 'sine', turn = d[17];
  return {
    model: COMMON_MODEL, kind: 'patch', voice: { mode: 'poly', octave: d[1] - 64 },
    osc: SEMIS.map((coarse, n) => ({ on: d[BAR + n] > 0, wave, coarse, fine: 0, level: d[BAR + n] / 6 })),
    amp: { level: unit(d[0]), pan: 'off', env: { ...flat } },
    effects: {
      ...(d[13] ? { modulation: { type: d[12] ? 'chorus' : 'vibrato', level: d[13] / 4 } } : {}),
      ...(turn ? { rotary: { type: 'rotary', level: 1, rate: turn === FAST ? 1 : turn === SLOW ? 0.3 : 0 } } : {}),
      ...(d[18] ? { distortion: { type: 'overdrive', level: unit(d[18]) } } : {}),
      ...(d[19] ? { reverb: { type: 'reverb', level: unit(d[19]) } } : {}),
    },
    extra: own('yamaha-reface-yc', YC, d),
  };
}

export function ycFromCommon(c, base) {
  const { data: d, report, done } = begin(c, base, 'yamaha-reface-yc', YC, 'reface YC');
  if (done) return { data: d, report };
  d.fill(0, BAR, BAR + 9); d[17] = 0; d[19] = 0;
  const all = wavesOf(c), rom = all.find((o) => /^(rom|sample):/.test(o.wave || ''));
  let exact = !rom;
  if (!rom) {
    const count = { sine: 0, square: 0, saw: 0 };
    for (const o of all) {
      if (o.wave === 'noise') { report.dropped.push('noise'); continue; }
      const kind = /square|pulse/.test(o.wave) ? 'square' : /saw/.test(o.wave) ? 'saw' : 'sine', semi = num(o.coarse) ? o.coarse : 0;
      if (kind === 'sine' && o.wave !== 'sine') exact = false;
      count[kind] += o.level ?? 1;
      const [away, n] = SEMIS.map((s, i) => [Math.abs(s - semi), i]).sort((a, b) => a[0] - b[0])[0];
      if (away) exact = false;
      d[BAR + n] = Math.max(d[BAR + n], Math.max(1, Math.round(6 * Math.min(1, o.level ?? 1))));
    }
    const main = Object.entries(count).sort((a, b) => b[1] - a[1])[0][0];
    d[2] = { sine: 0, square: 1, saw: 2 }[main];
  }
  if (!d.subarray(BAR, BAR + 9).some(Boolean)) { d.fill(6, BAR, BAR + 3); exact = false; }
  (exact ? report.mapped : report.approximated).push(exact ? 'the drawbars' : `${rom ? String(rom.wave).replace(/^\w+:/, '') : 'the oscillators'} as drawbars`);
  effects(c, report, (kind, e) => {
    if (kind === 'rotary') { d[17] = !num(e.rate) ? SLOW : e.rate > 0.6 ? FAST : e.rate > 0 ? SLOW : STOPPED; return true; }
    if (kind === 'chorus' || kind === 'vibrato') { if (d[13]) return false; d[12] = kind === 'chorus' ? 1 : 0; d[13] = Math.max(1, Math.round(4 * Math.min(1, e.level))); return true; }
    if (kind === 'drive') { d[18] = fromUnit(e.level); return true; }
    if (kind === 'reverb') { d[19] = fromUnit(e.level); return true; }
    return false;
  });
  return { data: d, report: tidy(report) };
}
