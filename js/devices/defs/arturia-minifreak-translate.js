// MiniFreak controls <-> the shared synth model (core/mainlib/common.js): the values MIDI reaches, no more. Oscillator, filter
// and effect types are chosen on the unit and are never set by a translation.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, clamp } from './translate-helpers.js';
import { SIZE, LIVE, AT, initData } from './arturia-minifreak-params.js';
import { OSC1, OSC2 } from './arturia-minifreak-data.js';

export const FAMILY = 'arturia-minifreak';
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const u = (v) => Math.round((v / 127) * 1000) / 1000;
const b = (v) => (v === 63 || v === 64 ? 0 : Math.max(-1, Math.min(1, Math.round(((v - 63.5) / 63.5) * 1000) / 1000)));
const semis = (v) => Math.round((v - 63.5) * (48 / 63.5));
const ccOfSemis = (n) => clamp(63.5 + (n * 63.5) / 48, 0, 127);
const WAVE = { 'Basic Waves': 'saw', SuperWave: 'supersaw', VAnalog: 'square', Noise: 'noise' };
const wave = (t) => WAVE[t[0]] ?? `rom:${t[0]}`;

export function toCommon(d) {
  const g = (k) => d[AT[k]];
  const osc = (n, table) => ({ on: g(`volume${n}`) > 0, wave: wave(table[g(`osc${n}`)] ?? table[0]), coarse: semis(g(`tune${n}`)), fine: 0, level: u(g(`volume${n}`)), control1: u(g(`wave${n}`)), control2: u(g(`timbre${n}`)) });
  const env = { attack: u(g('attack')), decay: u(g('decay')), sustain: u(g('sustain')), release: u(g('release')) };
  return {
    model: COMMON_MODEL, kind: 'patch',
    voice: { portamento: { on: g('glide') > 0, time: u(g('glide')) } },
    osc: [osc(1, OSC1), osc(2, OSC2)],
    filter: { cutoff: u(g('cutoff')), resonance: u(g('reso')), envDepth: b(g('envamt')), env },
    amp: { level: u(g('volume')), env },
    lfo: [{ rate: u(g('lfo1rate')) }, { rate: u(g('lfo2rate')) }],
    extra: { family: FAMILY, model: FAMILY, controls: toBase64(Uint8Array.from(d)), match: hashBytes(d.slice(0, LIVE)) },
  };
}

export function fromCommon(c, base) {
  const r = emptyReport();
  const d = Uint8Array.from(base?.length === SIZE ? base : initData());
  if (c?.extra?.family === FAMILY && c.extra.controls) {
    const x = fromBase64(c.extra.controls);
    if (x.length === SIZE) { r.mapped.push('Every control (the same instrument)'); return { data: x, report: r }; }
  }
  const U = (k, v, what) => { if (num(v)) { d[AT[k]] = clamp(v * 127, 0, 127); if (what) r.mapped.push(what); } };
  const oscs = (c?.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0);
  [1, 2].forEach((n, i) => {
    const o = oscs[i];
    U(`volume${n}`, o ? o.level ?? 1 : 0, o ? `Volume ${n}` : null);
    if (!o) return;
    const t = num(o.coarse) ? o.coarse : 0;
    d[AT[`tune${n}`]] = ccOfSemis(clamp(t, -48, 48)); if (t) r.mapped.push(`Oscillator ${n} pitch`);
    if (o.fine) r.dropped.push(`Oscillator ${n} fine tuning`);
    if (o.wave) r.dropped.push(`Oscillator ${n} ${String(o.wave).replace(/^\w+:/, '')}: select the type on the unit`);
  });
  if (oscs.length > 2) r.dropped.push(`${oscs.length - 2} oscillator(s) beyond two`);
  const f = c?.filter || {};
  if (f.type) r.dropped.push(`Filter ${f.type}: select the type on the unit`);
  U('cutoff', f.cutoff, 'Cutoff'); U('reso', f.resonance, 'Resonance');
  if (num(f.envDepth)) { d[AT.envamt] = f.envDepth ? clamp(63.5 + f.envDepth * 63.5, 0, 127) : 64; r.mapped.push('Envelope to cutoff'); }
  const e = c?.amp?.env ?? f.env;
  if (e) {
    U('attack', e.attack, 'Attack'); U('decay', e.decay, 'Decay'); U('sustain', e.sustain, 'Sustain'); U('release', e.release, 'Release');
    if (f.env && c.amp?.env && JSON.stringify(f.env) !== JSON.stringify(c.amp.env)) r.dropped.push('Filter envelope (the amplifier\'s moves the filter)');
  }
  const p = c?.voice?.portamento;
  if (p) U('glide', p.on === false ? 0 : p.time ?? 0, 'Glide');
  (c?.lfo || []).forEach((l, i) => {
    if (!l) return;
    if (i > 1) { r.dropped.push(`LFO ${i + 1}`); return; }
    U(`lfo${i + 1}rate`, l.rate, `LFO ${i + 1} rate`);
    if (l.wave) r.dropped.push(`LFO ${i + 1} wave: choose it on the unit`);
  });
  if (c?.pitch?.lfo1 || f.lfo1) r.dropped.push('LFO depths: set them in the unit\'s matrix');
  for (const [k, x] of Object.entries(c?.effects || {})) if (x && (x.level ?? 0) > 0) r.dropped.push(`Effect ${x.type || k}: choose it on the unit`);
  return { data: d, report: tidy(r) };
}
