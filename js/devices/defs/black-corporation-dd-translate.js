// Deckard's Dream programs <-> the shared synth model (core/mainlib/common.js). Layer I is the first oscillator, layer II the second; the
// shared model has one filter and one volume envelope, layer I's (the louder layer's), and a sound from another instrument sets both layers alike.
// A program comes back exactly from `extra`.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp } from './translate-helpers.js';
import * as X from './black-corporation-dd-codec.js';
import { PARAMS, settingValue } from './black-corporation-dd-params.js';

export const FAMILY = 'black-corporation-deckards-dream';
const P = new Map(PARAMS.map((p) => [p.key, p]));
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const FEET = new Map([[127, -12], [101, 0], [76, 7], [50, 12], [25, 19], [0, 24]]);
const LFO = new Map([[127, 'sine'], [102, 'saw-down'], [76, 'saw-up'], [51, 'square'], [25, 'random'], [0, 'sample-hold']]);
const LFO_FROM = { sine: 127, triangle: 127, 'saw-down': 102, saw: 76, 'saw-up': 76, square: 51, pulse: 51, random: 25, 'sample-glide': 25, 'sample-hold': 0 };

export function toCommon(d) {
  const get = (k) => P.get(k).get(d);
  const u = (k) => get(k) / 127; const less = (k) => 1 - get(k) / 127;
  const L = d[55] < 118 ? 2 : 1; // the layer that is heard most
  const master = X.coarse(d[77]) + X.fine(d[78]);
  const osc = (n) => {
    const l = (k) => `l${n}.${k}`;
    const semis = FEET.get(get(l('feet'))) + master + (n === 2 ? X.detune(d[79]) : 0); const whole = Math.round(semis);
    const filtered = u(l('vcf')); const sq = get(l('square')); const saw = get(l('saw'));
    const wave = saw ? 'saw' : sq ? 'pulse' : u(l('sine')) > 0 ? 'sine' : 'noise';
    return { on: u(l('level')) > 0 && (n === 1 ? d[55] > 9 : d[55] < 246), wave, coarse: whole, fine: Math.round((semis - whole) * 100), pulseWidth: 0.5 + 0.4 * u(l('pw')), pwmDepth: u(l('pwm')), level: u(l('level')) * (wave === 'sine' ? u(l('sine')) : filtered) };
  };
  const l = (k) => `l${L}.${k}`;
  const mode = settingValue(d, 0); const bend = settingValue(d, 2); const noise = Math.max(u('l1.noise'), u('l2.noise'));
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: mode === 1 ? 'poly' : mode === 2 ? 'unison' : settingValue(d, 9) ? 'mono' : 'legato', portamento: { on: get('glide') !== 1, time: u('glideTime') }, bendUp: bend, bendDown: bend, octave: 0 },
    osc: [osc(1), osc(2), ...(noise > 0 ? [{ on: true, wave: 'noise', level: noise }] : [])],
    mix: { balance: 1 - (2 * d[55]) / 255 },
    pitch: { lfo1: less('lfo.vco') },
    filter: { type: get(l('hpf')) > get(l('lpf')) ? 'hpf' : 'lpf', slope: 12, cutoff: u(l('lpf')), resonance: Math.max(u(l('resL')), less('reso')), envDepth: u(l('al')), lfo1: less('lfo.vcf'), env: { attack: u(l('fa')), decay: u(l('fd')), sustain: 0, release: u(l('fr')) } },
    amp: { level: u(l('level')), lfo1: less('lfo.vca'), env: { attack: u(l('a')), decay: u(l('d')), sustain: u(l('s')), release: u(l('r')) } },
    lfo: [{ wave: LFO.get(get('lfo.wave')), rate: less('lfo.speed'), fade: 0 }],
    velocity: { on: get(l('velBril')) + get(l('velLevel')) > 0, depths: { level: u(l('velLevel')), cutoff: u(l('velBril')) } },
    extra: { family: FAMILY, model: FAMILY, program: toBase64(Uint8Array.from(d)), match: hashBytes(d) },
  };
}

export function fromCommon(cm, base) {
  const r = emptyReport();
  const own = cm?.extra?.family === FAMILY && cm.extra.program ? X.unpack(cm.extra.program) : null;
  if (own) { r.mapped.push('the whole program (the same instrument)'); return { data: own, report: r }; }
  const d = Uint8Array.from(base?.length === X.PROGRAM ? base : X.initProgram());
  const set = (k, v) => { const p = P.get(k); p.set(d, p.options ? v : clamp(v, p.min, p.max)); };
  const both = (k, x, what) => { if (num(x)) { set(`l1.${k}`, x * 127); set(`l2.${k}`, x * 127); if (what) r.mapped.push(what); } };
  const less = (k, x, what) => { if (num(x)) { set(k, 127 * (1 - Math.abs(x))); if (x && what) r.mapped.push(what); } };

  // oscillators
  const all = (cm?.osc || []).filter((o) => o && o.on !== false);
  const noise = all.find((o) => o.wave === 'noise'); const tones = all.filter((o) => o !== noise);
  const two = tones.slice(0, 2); const at = [];
  two.forEach((o, i) => {
    const L = i + 1; const w = String(o.wave || 'saw');
    const saw = /saw/.test(w); const square = /square|pulse/.test(w); const sine = /sine|triangle/.test(w); const known = saw || square || sine;
    set(`l${L}.saw`, saw || !known ? 1 : 0); set(`l${L}.square`, square ? 1 : 0); set(`l${L}.sine`, sine ? 127 * (num(o.level) ? o.level : 1) : 0); set(`l${L}.vcf`, sine ? 0 : 127);
    if (w === 'saw' || square || w === 'sine') r.mapped.push(`oscillator ${L} wave`); else r.approximated.push(`oscillator ${L} ${w.replace(/^rom:/, '')} → ${sine ? 'sine' : 'saw'}`);
    if (square && num(o.pulseWidth)) set(`l${L}.pw`, (Math.abs(o.pulseWidth - 0.5) / 0.4) * 127);
    if (square && num(o.pwmDepth)) set(`l${L}.pwm`, o.pwmDepth * 127);
    if (num(o.level)) { set(`l${L}.level`, o.level * 127); r.mapped.push(`oscillator ${L} level`); }
    at[i] = (num(o.coarse) ? o.coarse : o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : 0) + (num(o.fine) ? o.fine : 0) / 100 + 12 * (cm.voice?.octave || 0);
  });
  if (at.length) {
    const near = at.map((x) => [...FEET].reduce((a, b) => (Math.abs(b[1] - x) < Math.abs(a[1] - x) ? b : a)));
    near.forEach(([v], i) => set(`l${i + 1}.feet`, v));
    const rest = at.map((x, i) => x - near[i][1]);
    const best = (key, f, want) => { const p = P.get(key); let k = 64; for (let v = 0; v <= 127; v++) if (Math.abs(f(2 * v) - want) < Math.abs(f(2 * k) - want)) k = v; p.set(d, k); return f(2 * k); };
    const got = Math.abs(rest[0]) >= 0.5 ? best('coarse', X.coarse, rest[0]) : 0;
    const fine = Math.abs(rest[0] - got) > 0.01 ? best('fine', X.fine, rest[0] - got) : 0;
    const off = Math.abs(rest[0] - got - fine) > 0.05;
    let off2 = false;
    if (at.length > 1) { const want = rest[1] - got - fine; const have = Math.abs(want) > 0.004 ? best('detune2', X.detune, want) : 0; off2 = Math.abs(want - have) > 0.05; }
    (off || off2 ? r.approximated : r.mapped).push(off || off2 ? 'oscillator pitches: the nearest foot and tuning' : 'oscillator pitches');
  }
  if (two.length === 1) { d[55] = 255; } else if (num(cm?.mix?.balance)) { d[55] = clamp((1 - cm.mix.balance) * 127.5, 0, 255); r.mapped.push('oscillator balance'); }
  if (noise) both('noise', num(noise.level) ? noise.level : 0.5, 'noise');
  if (tones.length > 2) r.dropped.push(`oscillators 3-${tones.length}`);
  if (tones.some((o) => o.sync)) r.dropped.push('oscillator sync');
  if (cm?.mix?.crossMod) r.dropped.push('cross modulation');
  if (cm?.mix?.ring) r.dropped.push('ring modulation');

  // filter, envelopes
  const f = cm?.filter;
  if (f) {
    if (f.type === 'hpf') { both('hpf', f.cutoff, 'high-pass cutoff'); both('resH', f.resonance, 'resonance'); both('lpf', 1); both('resL', 0); } else {
      both('lpf', f.cutoff, 'cutoff'); both('resL', f.resonance, 'resonance');
      if (f.type === 'bpf') { both('hpf', num(f.cutoff) ? f.cutoff * 0.8 : undefined); r.approximated.push('band-pass filter → high-pass and low-pass together'); } else if (f.type && f.type !== 'lpf') r.approximated.push(`${f.type} filter → low-pass`);
      if (f.slope > 12) r.approximated.push(`${f.slope} dB filter → 12 dB`);
    }
    if (num(f.envDepth)) { both('al', Math.max(0, f.envDepth), f.envDepth > 0 ? 'filter envelope depth' : ''); if (f.envDepth < 0) r.dropped.push('negative filter envelope depth'); }
    if (f.env) { both('fa', f.env.attack); both('fd', f.env.decay); both('fr', f.env.release); r.mapped.push('filter envelope'); if (f.env.sustain > 0) r.dropped.push('filter envelope sustain (this one falls back to the cutoff)'); }
    if (num(f.keyTrack) && f.keyTrack) r.dropped.push('filter key tracking');
    less('lfo.vcf', f.lfo1, 'LFO to filter');
  }
  const e = cm?.amp?.env;
  if (e) { both('a', e.attack); both('d', e.decay); both('s', e.sustain); both('r', e.release); r.mapped.push('volume envelope'); }
  less('lfo.vca', cm?.amp?.lfo1, 'LFO to volume'); less('lfo.vco', cm?.pitch?.lfo1, 'LFO to pitch');
  if (cm?.pitch?.envDepth) r.dropped.push('pitch envelope');

  // LFO, voices, touch
  const lfo = cm?.lfo?.[0];
  if (lfo) { less('lfo.speed', lfo.rate, 'LFO speed'); if (lfo.wave in LFO_FROM) { set('lfo.wave', LFO_FROM[lfo.wave]); (lfo.wave === 'triangle' ? r.approximated : r.mapped).push(lfo.wave === 'triangle' ? 'LFO triangle → sine' : 'LFO wave'); } if (lfo.fade) r.dropped.push('LFO delay'); }
  if ([cm?.filter?.lfo2, cm?.pitch?.lfo2, cm?.amp?.lfo2].some((x) => x)) r.dropped.push('the second LFO');
  const v = cm?.voice;
  if (v) {
    if (v.mode) { set('mode', v.mode === 'poly' ? 1 : v.mode === 'unison' ? 2 : 0); set('monoMode', v.mode === 'mono' ? 1 : 0); r.mapped.push('voice mode'); }
    if (v.portamento) { set('glide', v.portamento.on ? 0 : 1); if (num(v.portamento.time)) set('glideTime', v.portamento.time * 127); r.mapped.push('portamento'); }
    if (v.bendUp >= 1) { set('bendRange', v.bendUp); r.mapped.push('pitch bend range'); }
  }
  if (cm?.velocity) { const x = cm.velocity.depths || {}; if (cm.velocity.on === false) { both('velLevel', 0); both('velBril', 0); } else { both('velLevel', num(x.level) ? Math.abs(x.level) : undefined, 'velocity to volume'); both('velBril', num(x.cutoff) ? Math.abs(x.cutoff) : undefined, 'velocity to filter'); } }
  for (const k of Object.keys(cm?.effects || {})) if (cm.effects[k]) r.dropped.push(`${k} effect (the unit has none)`);
  return { data: d, report: tidy(r) };
}
