// Radikal Accelerator sound <-> the shared synth model (core/mainlib/common.js).
//
// Three oscillators whose waveform runs from sine over triangle and sawtooth to rectangle (the sawtooth at 63 is on a picture of the
// manual; the triangle halfway below it is taken), noise, two filters, string filter, six envelopes. The numbers of the filter types are
// not published: a type is reported, never set. An Accelerator sound comes back exactly from `extra`.

import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { PARAMS, SIZE, BY_KEY, SOURCES, TARGETS } from './radikal-accelerator-params.js';

const FAMILY = 'radikal-accelerator';
const WAVES = [['sine', 0], ['triangle', 32], ['saw', 63], ['square', 127]];
const LFO_WAVES = [['sine', 0], ['triangle', 32], ['saw', 64], ['square', 96], ['sample-hold', 127]];
const nearest = (list, v) => list.reduce((a, b) => (Math.abs(b[1] - v) < Math.abs(a[1] - v) ? b : a))[0];
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const get = (d, key) => readParam(d, BY_KEY.get(key));
const put = (d, key, v) => writeParam(d, BY_KEY.get(key), v);
const STAGES = ['attack', 'decay', 'sustain', 'release'];
const envOf = (d, n) => Object.fromEntries(STAGES.map((k) => [k, unit(get(d, `env${n}.${k}`))]));

/** One sawtooth through filter 1, held as long as the key; effects off. */
export function initSound() {
  const d = new Uint8Array(SIZE);
  const set = (o) => { for (const [k, v] of Object.entries(o)) put(d, k, v); };
  set({ 'vco1.volume': 127, 'vco1.feed1': 127, 'flt1.cutoff': 255, 'flt2.cutoff': 255, 'flt3.cutoff': 255, 'flt1.level': 127, 'flt2.level': 127, 'flt3.level': 127,
    'part.volume': 100, 'bus.main': 127, 'master.volume': 100, 'fx.wet': 63, 'bend.up': 2, 'bend.down': -2, 'lfo1.rate': 64, 'lfo2.rate': 64, 'lfo3.rate': 64 });
  for (const n of [1, 2, 3]) set({ [`vco${n}.wave`]: 63, [`vco${n}.scale`]: 12 });
  for (let n = 1; n < 7; n++) set({ [`env${n}.sustain`]: 127, [`env${n}.release`]: 10 });
  for (const [n, from, to] of [[3, 'ADSR3', 'FLT1CUT'], [4, 'ADSR4', 'FLT2CUT']]) set({ [`mod${n}.source`]: SOURCES.indexOf(from), [`mod${n}.target`]: TARGETS.indexOf(to) });
  return d;
}

export function toCommon(d) {
  const osc = [1, 2, 3].map((n) => {
    const wave = nearest(WAVES, get(d, `vco${n}.wave`)), volume = get(d, `vco${n}.volume`), level = unit(volume);
    const on = level > 0 && (get(d, `vco${n}.feed1`) > 0 || get(d, `vco${n}.feed2`) > 0);
    return { on, wave, coarse: get(d, `vco${n}.coarse`), fine: get(d, `vco${n}.fine`), level, ...(wave === 'square' ? { pulseWidth: 0.5 } : {}), ...(n === 1 && get(d, 'vco1.sync') ? { sync: true } : {}) };
  });
  const noise = unit(get(d, 'noise.volume'));
  if (noise && (get(d, 'noise.feed1') || get(d, 'noise.feed2'))) osc.push({ on: true, wave: 'noise', coarse: 0, fine: 0, level: noise });
  // the envelope's depth is a node of the modulation matrix; only its place in a new sound is known
  const env3 = get(d, 'mod3.source') === SOURCES.indexOf('ADSR3') && get(d, 'mod3.target') === TARGETS.indexOf('FLT1CUT');
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { mode: get(d, 'mono.mode') ? (get(d, 'mono.trigger') ? 'mono' : 'legato') : 'poly', portamento: { on: get(d, 'glide.mode') > 0, time: unit(get(d, 'glide.up')) }, bendUp: get(d, 'bend.up'), bendDown: Math.abs(get(d, 'bend.down')) },
    osc,
    mix: { ring: unit(get(d, 'ring.volume')) },
    filter: { cutoff: (get(d, 'flt1.cutoff') + 255) / 510, resonance: unit(get(d, 'flt1.reso')), envDepth: env3 ? Math.max(-1, Math.min(1, get(d, 'mod3.depth') / 255)) : 0, env: envOf(d, 3) },
    amp: { level: unit(get(d, 'part.volume')), pan: 'off', env: envOf(d, 1) },
    lfo: [1, 2].map((n) => ({ wave: nearest(LFO_WAVES, get(d, `lfo${n}.wave`)), rate: unit(get(d, `lfo${n}.rate`)) })),
    effects: { modulation: { type: 'chorus', level: unit(get(d, 'chr.wet')) }, delay: { type: 'delay', level: unit(get(d, 'dly.wet')) } },
    extra: { family: FAMILY, sound: toBase64(d.slice(0, SIZE)), match: hashBytes(d.slice(0, SIZE)) },
  };
}

export function fromCommon(c, _base) {
  const d = initSound(), r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.sound) {
    const own = fromBase64(c.extra.sound);
    for (const p of PARAMS) writeParam(d, p, readParam(own, p)); // each value inside its range
    r.mapped.push('the whole sound (the same instrument)');
    return { data: d, report: r };
  }
  const level = (key, v, what) => { if (num(v)) { put(d, key, fromUnit(Math.min(1, Math.abs(v)))); r.mapped.push(what); } };

  const on = (c.osc || []).filter((o) => o && o.on !== false && o.level !== 0);
  const noise = on.find((o) => o.wave === 'noise');
  if (noise) { level('noise.volume', noise.level ?? 1, 'Noise'); put(d, 'noise.feed1', 127); }
  const tones = on.filter((o) => o.wave !== 'noise');
  if (on.length) for (const n of [1, 2, 3]) { put(d, `vco${n}.volume`, 0); put(d, `vco${n}.feed1`, 0); }
  for (const [i, o] of tones.slice(0, 3).entries()) {
    const n = i + 1, w = String(o.wave ?? 'saw').replace(/^(rom|sample):/, '').replace(/^pulse$/, 'square').replace(/^(supersaw|saw-up|saw-down)$/, 'saw').replace(/^triangle-mod$/, 'triangle');
    const own = WAVES.find(([k]) => k === w);
    put(d, `vco${n}.wave`, own ? own[1] : 63);
    if (own && w === o.wave && w !== 'triangle') r.mapped.push('Oscillator wave'); else r.approximated.push(`Oscillator ${n}: ${o.wave ?? 'saw'} as ${own ? w : 'saw'}`);
    if (num(o.pulseWidth) && Math.abs(o.pulseWidth - 0.5) > 0.01) r.dropped.push('Pulse width (its scale here is not published)');
    put(d, `vco${n}.coarse`, o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : Number(o.coarse) || 0);
    put(d, `vco${n}.fine`, Number(o.fine) || 0);
    put(d, `vco${n}.volume`, fromUnit(num(o.level) ? o.level : 1)); put(d, `vco${n}.feed1`, 127);
    r.mapped.push('Oscillator tuning and level');
    if (o.sync && n === 1) { put(d, 'vco1.sync', 127); r.mapped.push('Sync'); }
  }
  if (tones.length > 3) r.dropped.push('Oscillators after the third');
  if (c.mix?.ring) { level('ring.volume', c.mix.ring, 'Ring modulator'); put(d, 'ring.feed1', 127); }

  const env = (n, e, what) => { if (!e) return; for (const k of STAGES) if (num(e[k])) put(d, `env${n}.${k}`, fromUnit(e[k])); r.approximated.push(`${what} (times by the knob's place)`); };
  const f = c.filter;
  if (f) {
    if (num(f.cutoff)) { put(d, 'flt1.cutoff', f.cutoff * 510 - 255); r.approximated.push('Cutoff (by the knob\'s place)'); }
    level('flt1.reso', f.resonance, 'Resonance');
    if (num(f.envDepth)) { put(d, 'mod3.depth', f.envDepth * 255); r.approximated.push('Filter envelope depth'); }
    if (f.type) r.dropped.push(`Filter type ${f.type}: select it on the page, its numbers are not published`);
    if (f.keyTrack) r.dropped.push('Filter key tracking');
    env(3, f.env, 'Filter envelope');
  }
  if (c.amp) { env(1, c.amp.env, 'Volume envelope'); level('part.volume', c.amp.level, 'Volume'); }
  const v = c.voice;
  if (v) {
    if (v.mode && v.mode !== 'poly') { put(d, 'mono.mode', 1); put(d, 'mono.trigger', v.mode === 'legato' ? 0 : 2); r.mapped.push('Mono mode'); if (v.mode === 'unison') r.dropped.push('Unison (set it on the unit)'); }
    if (v.portamento?.on) { put(d, 'glide.mode', 2); if (num(v.portamento.time)) for (const k of ['up', 'down']) put(d, `glide.${k}`, fromUnit(v.portamento.time)); r.mapped.push('Glide'); }
    if (num(v.bendUp)) put(d, 'bend.up', v.bendUp);
    if (num(v.bendDown)) put(d, 'bend.down', -Math.abs(v.bendDown));
  }
  for (const [i, l] of (c.lfo || []).slice(0, 3).entries()) {
    const w = LFO_WAVES.find(([k]) => k === String(l?.wave ?? '').replace(/^saw-(up|down)$/, 'saw').replace(/^pulse$/, 'square'));
    if (w) { put(d, `lfo${i + 1}.wave`, w[1]); r.approximated.push('LFO wave'); }
    level(`lfo${i + 1}.rate`, l?.rate, 'LFO rate');
  }
  if ([c.pitch?.lfo1, c.pitch?.lfo2, f?.lfo1, f?.lfo2, c.amp?.lfo1, c.amp?.lfo2].some(Boolean)) r.dropped.push('LFO depths (nodes of the modulation matrix)');
  if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');
  if (c.effects?.modulation?.level) { if (/chorus/i.test(c.effects.modulation.type || '')) level('chr.wet', c.effects.modulation.level, 'Chorus level'); else r.dropped.push(`Effect ${c.effects.modulation.type || ''}`.trim()); }
  if (c.effects?.delay?.level) { level('dly.wet', c.effects.delay.level, 'Delay level'); r.dropped.push('Delay time'); }
  if (Object.values(c.velocity?.depths || {}).some(Boolean)) r.dropped.push('Velocity depths');
  if (Object.values(c.controller?.depths || {}).some(Boolean)) r.dropped.push('Controller depths');
  return { data: d, report: tidy(r) };
}
