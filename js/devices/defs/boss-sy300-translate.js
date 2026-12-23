// Boss SY-300 patches <-> the shared synth model (core/mainlib/common.js). The three oscillators each have a filter, an
// amplifier and two LFOs: the shared model takes OSC1's, and gives them to every oscillator. The whole patch travels in
// `extra`, so another SY-300 gets every byte.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, effectKind, hashBytes, paramIO, tidy } from './translate-helpers.js';
import { PATCH, PATCH_PARAMS, defaults, textOf } from './boss-sy300-params.js';
import * as D from './boss-sy300-data.js';

const FAMILY = 'boss-sy300';
const P = Object.fromEntries(PATCH_PARAMS.map((p) => [p.key, p]));
const WAVES = ['sine', 'saw', 'triangle', 'square', 'square', 'supersaw', 'noise', 'audio-in'];
const LFOS = ['sine', 'saw', 'saw', 'triangle', 'square', 'random', 'sample-hold'];
const FILTERS = [null, 'lpf', 'hpf', 'bpf', 'lpf'];
const KNOB = 100; // rates: 0-100, then note values
const num = (v) => typeof v === 'number' && Number.isFinite(v);
/** The first key of a label in a section and card. */
const K = (section, group, label) => PATCH_PARAMS.find((p) => p.section === section && p.group === group && p.label === label).key;

export const nameOf = (d) => String.fromCharCode(...d.slice(0, 16)).trimEnd();
export function setName(d, name) {
  const s = String(name ?? '');
  for (let i = 0; i < 16; i++) { const c = s.charCodeAt(i); d[i] = c >= 32 && c <= 126 ? c : 32; }
  return d;
}

const { get } = paramIO(PATCH_PARAMS);
const span = (p) => p.max - p.min;
const part = (d, k) => (get(d, k) - P[k].min) / span(P[k]);
const both = (d, k) => part(d, k) * 2 - 1;
const shown = (d, k) => Number(textOf(P[k])(get(d, k)));

export function toCommon(d) {
  const osc = [], lfo = [];
  for (let n = 0; n < 3; n++) {
    const s = `osc${n + 1}`, on = get(d, K(s, 'Wave', 'On')), w = get(d, K(s, 'Wave', 'Waveform'));
    osc.push({
      wave: WAVES[w], coarse: shown(d, K(s, 'Pitch', 'Pitch')), fine: shown(d, K(s, 'Pitch', 'Fine')), level: on ? part(d, K(s, 'Amp', 'Level')) : 0, pan: both(d, K(s, 'Amp', 'Pan')),
      ...(w === 4 ? { pulseWidth: 0.5 + part(d, K(s, 'Wave', 'Pulse width')) / 2, pwmDepth: both(d, K(s, 'Wave', 'PWM env depth')) } : {}),
      ...(w === 5 ? { control1: part(d, K(s, 'Wave', 'Detune')) } : {}), ...(n ? { sync: get(d, K(s, 'Wave', 'Sync')) > 0 } : {}),
    });
  }
  const f = (l) => K('osc1', 'Filter', l), type = get(d, f('Type'));
  for (const c of ['LFO1', 'LFO2']) lfo.push({ on: !!get(d, K('osc1', c, 'On')), wave: LFOS[get(d, K('osc1', c, 'Waveform'))], rate: Math.min(1, get(d, K('osc1', c, 'Rate')) / KNOB) });
  const depth = (what) => Object.fromEntries(['LFO1', 'LFO2'].map((c) => [c.toLowerCase(), get(d, K('osc1', c, 'On')) ? part(d, K('osc1', c, `${what} depth`)) : 0]));
  const effects = {};
  for (let n = 1; n <= 4; n++) {
    if (!get(d, `fx${n}_0`)) continue;
    const text = D.FX_TYPES[get(d, `fx${n}_1`)], kind = effectKind(text);
    if (kind && !effects[kind]) effects[kind] = { type: text };
  }
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d), voice: { mode: 'poly' }, osc,
    mix: { ring: get(d, K('osc2', 'Wave', 'Ring')) > 0 || get(d, K('osc3', 'Wave', 'Ring')) > 0 },
    pitch: { ...depth('Pitch'), envDepth: both(d, K('osc1', 'Pitch', 'Env depth')), env: { attack: part(d, K('osc1', 'Pitch', 'Env attack')) } },
    filter: type ? { type: FILTERS[type], slope: get(d, f('Slope')) ? 24 : 12, cutoff: part(d, f('Cutoff')), resonance: part(d, f('Resonance')), envDepth: both(d, f('Env depth')), env: { attack: part(d, f('Env attack')) }, ...depth('Filter') } : { type: 'off' },
    amp: { level: part(d, 'com_16'), env: { attack: part(d, K('osc1', 'Amp', 'Env attack')) }, ...depth('Amp') },
    lfo, effects, extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d.slice(16)) },
  };
}

export function fromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.program) {
    const d = fromBase64(c.extra.program);
    if (d.length === PATCH.size) { if (c.name) setName(d, c.name); r.mapped.push('the whole patch'); return { data: d, report: r }; }
  }
  const d = Uint8Array.from(base?.length === PATCH.size ? base : defaults(PATCH, PATCH_PARAMS));
  const { set } = paramIO(PATCH_PARAMS, r);
  const amount = (k, v, what) => { if (num(v)) set(d, k, clamp(P[k].min + v * span(P[k]), P[k].min, P[k].max), what); };
  const signed = (k, v, what) => { if (num(v)) amount(k, (v + 1) / 2, what); };
  const number = (k, v, what) => { // the stored value whose shown number is nearest
    if (!num(v)) return;
    const lo = Number(textOf(P[k])(P[k].min)), hi = Number(textOf(P[k])(P[k].max));
    if (v < lo || v > hi) r.approximated.push(`${what} ${v} -> ${v < lo ? lo : hi}`);
    amount(k, (clamp(v, lo, hi) - lo) / (hi - lo), what);
  };
  if (c?.name) setName(d, c.name);
  const oscs = c?.osc ?? [];
  if (oscs.length > 3) r.dropped.push(`${oscs.length - 3} oscillator(s)`);
  for (let n = 0; n < 3; n++) {
    const s = `osc${n + 1}`, o = oscs[n], k = (card, label) => K(s, card, label);
    if (oscs.length) set(d, k('Wave', 'On'), o && o.level !== 0 ? 1 : 0);
    if (o) {
      const id = String(o.wave ?? 'saw'), pw = o.pulseWidth !== undefined && id === 'square';
      let w = pw ? 4 : WAVES.indexOf(id);
      if (w < 0) { w = /tri/i.test(id) ? 2 : /sin/i.test(id) ? 0 : /sq|pulse/i.test(id) ? 3 : 1; r.approximated.push(`OSC${n + 1} wave ${id.replace(/^rom:/, '')} -> ${P[k('Wave', 'Waveform')].options[w][1]}`); } else r.mapped.push(`OSC${n + 1} wave`);
      set(d, k('Wave', 'Waveform'), w);
      if (pw) { amount(k('Wave', 'Pulse width'), Math.min(1, Math.abs(o.pulseWidth - 0.5) * 2), 'Pulse width'); signed(k('Wave', 'PWM env depth'), o.pwmDepth, 'PWM depth'); }
      if (w === 5) amount(k('Wave', 'Detune'), o.control1, 'Detune');
      number(k('Pitch', 'Pitch'), o.coarse, `OSC${n + 1} pitch`); number(k('Pitch', 'Fine'), o.fine, `OSC${n + 1} fine`);
      if (o.level) amount(k('Amp', 'Level'), o.level, 'Oscillator levels');
      signed(k('Amp', 'Pan'), o.pan, 'Pan');
      if (n && o.sync !== undefined) set(d, k('Wave', 'Sync'), o.sync ? 1 : 0, 'Sync');
    }
    const f = c?.filter;
    if (f) {
      const t = FILTERS.indexOf(f.type);
      set(d, k('Filter', 'Type'), t > 0 ? t : f.type === 'off' ? 0 : 1);
      if (t <= 0 && f.type && f.type !== 'off') r.approximated.push(`Filter ${f.type} -> LPF`);
      if (num(f.slope)) set(d, k('Filter', 'Slope'), f.slope > 12 ? 1 : 0);
      amount(k('Filter', 'Cutoff'), f.cutoff, 'Cutoff'); amount(k('Filter', 'Resonance'), f.resonance, 'Resonance');
      signed(k('Filter', 'Env depth'), f.envDepth, 'Filter envelope depth'); amount(k('Filter', 'Env attack'), f.env?.attack, 'Filter attack');
    }
    amount(k('Amp', 'Env attack'), c?.amp?.env?.attack, 'Amp attack');
    signed(k('Pitch', 'Env depth'), c?.pitch?.envDepth, 'Pitch envelope depth'); amount(k('Pitch', 'Env attack'), c?.pitch?.env?.attack, 'Pitch attack');
    ['LFO1', 'LFO2'].forEach((card, i) => {
      const l = c?.lfo?.[i], key = card.toLowerCase();
      if (!l) return;
      const w = LFOS.indexOf(l.wave), depths = [['Pitch', c.pitch?.[key]], ['Filter', c.filter?.[key]], ['Amp', c.amp?.[key]]];
      set(d, k(card, 'On'), l.on ?? depths.some(([, v]) => v) ? 1 : 0);
      if (l.wave) set(d, k(card, 'Waveform'), w < 0 ? 3 : w);
      if (num(l.rate)) set(d, k(card, 'Rate'), clamp(l.rate * KNOB, 0, KNOB), `${card} rate`);
      for (const [what, v] of depths) if (num(v)) amount(k(card, `${what} depth`), Math.abs(v), `${card} depths`);
    });
  }
  amount('com_16', c?.amp?.level, 'Level');
  const e = c?.amp?.env;
  if (e && (e.decay !== undefined || e.release !== undefined)) r.dropped.push('decay, sustain and release: the string gives them');
  const wanted = Object.values(c?.effects ?? {}).filter((x) => x?.type).slice(0, 4);
  wanted.forEach((x, i) => {
    const exact = D.FX_TYPES.findIndex((y) => y.toLowerCase() === String(x.type).toLowerCase()), kind = effectKind(x.type), t = exact >= 0 ? exact : D.FX_TYPES.findIndex((y) => kind && effectKind(y) === kind);
    if (t < 0) { r.dropped.push(`effect ${x.type}`); return; }
    d[P[`fx${i + 1}_0`].offset] = 1; d[P[`fx${i + 1}_1`].offset] = t; r.approximated.push(`Effect ${x.type} -> FX${i + 1} ${D.FX_TYPES[t]} with its first settings`);
  });
  if (oscs.length) r.approximated.push('One filter and LFO pair for all three oscillators');
  return { data: d, report: tidy(r) };
}
