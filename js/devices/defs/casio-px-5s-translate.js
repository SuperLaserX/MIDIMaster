// Casio PX-5S tones and stage setups <-> the shared model of the Head Library (core/mainlib/common.js). A sound carries its
// bytes (family "casio-px5s") and comes back whole. Waves, drum instruments and built-in tones go by their names ("rom:<name>").

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam } from '../../core/model/memmap.js';
import { clamp, effectKind, hashBytes, nearestName, tidy } from './translate-helpers.js';
import { writeParam } from '../../core/model/memmap.js';
import * as P from './casio-px-5s-params.js';
import * as D from './casio-px-5s-data.js';

const FAMILY = 'casio-px5s';
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const u = (v, max = 127) => Math.max(0, Math.min(1, v / max));
const bip = (v, span = 64) => Math.max(-1, Math.min(1, v / span));
const LFO = ['sine', 'triangle', 'saw-up', 'saw-down', 'pulse', 'square', 'pulse'];
const LFO_AT = { sine: 0, triangle: 1, 'triangle-mod': 1, 'saw-up': 2, saw: 3, 'saw-down': 3, square: 5, pulse: 4 };
const FILTER = ['lpf', 'hpf', 'bpf', 'lpf', 'lpf'], FILTER_AT = { lpf: 0, hpf: 1, bpf: 2 };
const wave = (name) => D.WAVES.indexOf(name);
const PLAIN = { sine: wave('Sin Wave'), triangle: wave('Sin Wave'), 'triangle-mod': wave('Sin Wave'), saw: wave('SawtoothWave'), supersaw: wave('SawtoothWave'), feedback: wave('SawtoothWave'), square: wave('Square Wave'), pulse: wave('Pulse Wave'), noise: wave('White Noise') };
const PLAIN_OF = new Map(['sine', 'saw', 'square', 'pulse', 'noise'].map((k) => [PLAIN[k], k]));
const MELODY = P.GROUPS.filter((g) => g.kind === 'melody');

/** Settings by card and label, as the page shows them. */
function access(im, d, r) {
  const map = (im.byLabel ??= new Map(im.params.map((p) => [`${p.group}|${p.label}`, p])));
  const find = (group, label) => { const p = map.get(`${group}|${label}`); if (!p) throw new Error(`no setting ${group} ${label}`); return p; };
  return { get: (g, l) => readParam(d, find(g, l)), set: (g, l, v, what) => { if (!num(v)) return; writeParam(d, find(g, l), v); if (what) r.mapped.push(what); } };
}
function own(c, key, r, size) {
  if (c?.extra?.family !== FAMILY || !c.extra[key]) return null;
  const d = fromBase64(c.extra[key]); if (d.length !== size) return null;
  r.mapped.push('every setting'); return { data: d, report: r };
}
const extraOf = (key, d, at) => ({ family: FAMILY, model: 'casio-px-5s', [key]: toBase64(Uint8Array.from(d)), match: hashBytes(Array.from(d).filter((_, i) => i < at || i >= at + 16)) });
const cleanName = (t) => String(t ?? '').replace(/[^ -~]/g, ' ');

function effects(im, d, g) {
  const t = P.DSP[P.stored(d, im.dsp.type)], out = {};
  if (t && t[0] !== 'Off') { const kind = effectKind(t[0]) ?? 'other'; out[kind === 'delay' ? 'delay' : 'modulation'] = { type: kind === 'delay' ? 'delay' : t[0], level: 1 }; }
  if (g('Sends', 'Reverb send')) out.reverb = { type: 'hall', level: u(g('Sends', 'Reverb send')) };
  if (g('Sends', 'Delay send') && !out.delay) out.delay = { type: 'delay', level: u(g('Sends', 'Delay send')) };
  return out;
}
const lfoOf = (g, rel) => { const w = g('Pitch LFO', 'Waveform'), x = (l, c) => (rel ? u(g(c, l) + 64) : u(g(c, l))); return [{ ...(LFO[w] ? { wave: LFO[w] } : {}), rate: x('Rate', 'Pitch LFO'), fade: x('Rise', 'Pitch LFO') }, { ...(LFO[g('Filter and amp LFO', 'Waveform')] ? { wave: LFO[g('Filter and amp LFO', 'Waveform')] } : {}), rate: x('Rate', 'Filter and amp LFO') }]; };

const TO = {
  melody(d, g) {
    const b = P.baseOf(d), name = b && D.TONES[b.group.msb][b.n];
    return {
      voice: { mode: 'poly', octave: g('Tone', 'Octave'), portamento: { on: !!g('Tone', 'Portamento'), time: u(g('Tone', 'Portamento time')) } },
      ...(name ? { osc: [{ on: true, wave: `rom:${name}`, coarse: 0, fine: 0, level: 1 }] } : {}),
      amp: { level: u(g('Tone', 'Level')) }, filter: { type: 'lpf', cutoff: u(g('Filter', 'Cutoff') + 128, 255), resonance: u(g('Filter', 'Resonance') + 128, 255), envDepth: u(g('Filter', 'Envelope depth')) },
      pitch: { lfo1: bip(g('Pitch LFO', 'Depth')) }, lfo: lfoOf(g, true), velocity: { on: true, depths: { amp: bip(g('Amp', 'Velocity sense'), 63), cutoff: bip(g('Filter', 'Velocity sense'), 63) } },
    };
  },
  hex(d, g) {
    const l = [0, 1, 2, 3, 4, 5], first = l.find((i) => g(`Layer ${i + 1}: Wave`, 'On')) ?? 0, L = (t) => `Layer ${first + 1}: ${t}`;
    const env = (t) => { const e = L(`${t} envelope`); return { attack: u(g(e, 'Attack time')), decay: u(g(e, 'Decay 1 time')), sustain: u(g(e, 'Decay 3 level')), release: u(g(e, 'Release 1 time')) }; };
    return {
      voice: { mode: 'poly', portamento: { on: !!g('Tone', 'Portamento'), time: u(g('Tone', 'Portamento time')) } },
      osc: l.map((i) => { const n = `Layer ${i + 1}: `, w = g(`${n}Wave`, 'Wave'); return { on: !!g(`${n}Wave`, 'On'), wave: PLAIN_OF.get(w) ?? `rom:${D.WAVES[w] ?? `wave ${w}`}`, coarse: g(`${n}Pitch`, 'Coarse tune') + 12 * g(`${n}Pitch`, 'Octave'), fine: Math.round((g(`${n}Pitch`, 'Fine tune') * 100) / 512), level: u(g(`${n}Amp`, 'Volume')), low: g(`${n}Wave`, 'Lowest key'), high: g(`${n}Wave`, 'Highest key') }; }),
      filter: { type: FILTER[g(L('Filter'), 'Type')] ?? 'lpf', cutoff: u(g(L('Filter'), 'Cutoff')), resonance: u(g(L('Filter'), 'Resonance')), envDepth: u(g(L('Filter'), 'Envelope depth')), lfo1: bip(g('Filter LFO', 'Depth'), 128), env: env('Filter') },
      amp: { level: u(g('Layers together', 'Volume of all layers')), lfo1: bip(g('Amp LFO', 'Depth'), 128), env: env('Amp') },
      pitch: { lfo1: bip(g('Pitch LFO', 'Depth'), 128) }, lfo: lfoOf(g, false), velocity: { on: g(L('Amp'), 'Velocity sense') !== 0, depths: { amp: bip(g(L('Amp'), 'Velocity sense'), 63), cutoff: bip(g(L('Filter'), 'Velocity sense'), 63) } },
    };
  },
  drums: (d) => ({ keys: Array.from({ length: 128 }, (_, note) => ({ note, name: P.drumOf(d, note) })).filter((x) => x.name && x.name !== 'Blank Inst') }),
};

const FROM = {
  melody(d, c, r, set) {
    const w = (c.osc ?? []).find((x) => x && x.on !== false)?.wave;
    if (w) {
      const want = String(w).replace(/^\w+:/, ''), all = MELODY.flatMap((g) => D.TONES[g.msb].map((name, n) => ({ g, n, name }))), guess = { saw: 'Saw Lead 1', supersaw: 'Saw Lead 2', square: 'Square Lead1', pulse: 'Pulse Lead 1', sine: 'Sine Lead', triangle: 'Sine Lead' }[want], at = guess ? all.findIndex((x) => x.name === guess) : nearestName(want, all.map((x) => x.name));
      if (at >= 0) { P.setBase(d, all[at].g, all[at].n); (all[at].name === want ? r.mapped : r.approximated).push(`Sound ${want} as the tone ${all[at].name}`); } else r.dropped.push(`Sound ${want} (no such tone)`);
      if ((c.osc ?? []).filter((x) => x && x.on !== false).length > 1) r.dropped.push('Oscillators after the first');
    }
    set('Tone', 'Octave', num(c.voice?.octave) ? clamp(c.voice.octave, -2, 2) : undefined, 'Octave');
    if (num(c.filter?.cutoff)) { set('Filter', 'Cutoff', c.filter.cutoff * 255 - 128); r.approximated.push('Cutoff as a change of the tone\'s own'); }
    if (num(c.filter?.resonance)) set('Filter', 'Resonance', c.filter.resonance * 255 - 128);
    if (c.amp?.env || c.filter?.env) r.dropped.push('Envelopes (the tone keeps its own)');
    const l = c.lfo?.[0]; if (l) { if (l.wave) set('Pitch LFO', 'Waveform', LFO_AT[l.wave] ?? 0); if (num(l.rate)) set('Pitch LFO', 'Rate', l.rate * 127 - 64, 'LFO 1'); }
    if (num(c.pitch?.lfo1)) set('Pitch LFO', 'Depth', c.pitch.lfo1 * 63);
    if (num(c.velocity?.depths?.amp)) set('Amp', 'Velocity sense', c.velocity.depths.amp * 63);
  },
  hex(d, c, r, set) {
    const list = (c.osc ?? []).filter((x) => x && x.on !== false);
    for (let i = 0; i < P.LAYERS; i++) {
      const n = `Layer ${i + 1}: `, x = list[i];
      if (c.osc) set(`${n}Wave`, 'On', x ? 1 : 0);
      if (x) {
        const w = String(x.wave ?? 'saw'), bare = w.replace(/^\w+:/, ''), at = PLAIN[w] ?? Math.max(0, nearestName(bare, D.WAVES)), exact = D.WAVES[at] === bare || PLAIN_OF.get(at) === w;
        set(`${n}Wave`, 'Wave', at); r[exact ? 'mapped' : 'approximated'].push(`Oscillator ${i + 1} ${bare}${exact ? '' : ` as ${D.WAVES[at]}`}`);
        const semi = x.coarse === 'wide+' ? 24 : x.coarse === 'wide-' ? -24 : num(x.coarse) ? x.coarse : 0;
        set(`${n}Pitch`, 'Octave', 0); set(`${n}Pitch`, 'Coarse tune', semi); set(`${n}Pitch`, 'Fine tune', ((x.fine ?? 0) * 512) / 100); set(`${n}Amp`, 'Volume', (x.level ?? 1) * 127);
        set(`${n}Wave`, 'Lowest key', x.low); set(`${n}Wave`, 'Highest key', x.high);
      }
      for (const [t, e] of [['Filter', c.filter?.env], ['Amp', c.amp?.env]]) {
        if (!e) continue; const g = `${n}${t} envelope`;
        [['Initial level', 0], ['Attack time', (e.attack ?? 0) * 127], ['Attack level', 127], ['Decay 1 time', (e.decay ?? 0) * 127], ['Decay 1 level', (e.sustain ?? 1) * 127], ['Decay 2 time', 0], ['Decay 2 level', (e.sustain ?? 1) * 127], ['Decay 3 time', 0], ['Decay 3 level', (e.sustain ?? 1) * 127], ['Release 1 time', (e.release ?? 0) * 127], ['Release 1 level', 0], ['Release 2 time', 0], ['Release 2 level', 0]].forEach(([k, v]) => set(g, k, v));
        if (!i) r.mapped.push(`${t} envelope`);
      }
      const f = c.filter; if (f) { set(`${n}Filter`, 'Type', FILTER_AT[f.type ?? 'lpf'] ?? 0); if (num(f.cutoff)) set(`${n}Filter`, 'Cutoff', f.cutoff * 127); if (num(f.resonance)) set(`${n}Filter`, 'Resonance', f.resonance * 127); if (num(f.envDepth)) set(`${n}Filter`, 'Envelope depth', Math.max(0, f.envDepth) * 127); }
      if (num(c.velocity?.depths?.amp)) set(`${n}Amp`, 'Velocity sense', c.velocity.depths.amp * 63); if (num(c.velocity?.depths?.cutoff)) set(`${n}Filter`, 'Velocity sense', c.velocity.depths.cutoff * 63);
    }
    if (list.length > P.LAYERS) r.dropped.push('Oscillators after the sixth');
    if (c.filter) (FILTER_AT[c.filter.type ?? 'lpf'] === undefined ? r.approximated : r.mapped).push(`Filter ${c.filter.type ?? 'lpf'}`); if (c.filter?.envDepth < 0) r.dropped.push('Filter envelope turned over');
    if (c.mix?.ring) r.dropped.push('Ring modulation'); if (c.mix?.crossMod) r.dropped.push('Cross modulation'); if (['mono', 'legato'].includes(c.voice?.mode)) r.dropped.push('One note at a time');
    const l = c.lfo?.[0]; if (l) { if (l.wave) set('Pitch LFO', 'Waveform', LFO_AT[l.wave] ?? 0); if (num(l.rate)) set('Pitch LFO', 'Rate', l.rate * 127, 'LFO 1'); if (num(l.fade)) set('Pitch LFO', 'Rise', l.fade * 127); }
    const m = c.lfo?.[1] ?? l; if (m) { if (m.wave) set('Filter and amp LFO', 'Waveform', LFO_AT[m.wave] ?? 0); if (num(m.rate)) set('Filter and amp LFO', 'Rate', m.rate * 127); }
    if (num(c.pitch?.lfo1)) set('Pitch LFO', 'Depth', c.pitch.lfo1 * 127); if (num(c.filter?.lfo1)) set('Filter LFO', 'Depth', c.filter.lfo1 * 127); if (num(c.amp?.lfo1)) set('Amp LFO', 'Depth', c.amp.lfo1 * 127);
  },
  drums(d, c, r) {
    if (!Array.isArray(c.keys)) { r.dropped.push('Sound settings (a drum kit has none of them)'); return; }
    let near = 0;
    for (const x of c.keys) {
      if (!(x?.note >= 0 && x.note < 128) || !x.name) continue;
      const i = nearestName(x.name, D.INSTRUMENTS); if (i < 0) { r.dropped.push(`${x.name} (no such instrument)`); continue; }
      if (D.INSTRUMENTS[i] !== x.name) near++; writeParam(d, P.TONES.drums.keys[x.note].inst, i);
    }
    r[near ? 'approximated' : 'mapped'].push('Drum instruments by name');
  },
};

/** toCommon and fromCommon of one kind of tone. */
export function toneTranslator(kind) {
  const im = P.TONES[kind];
  return {
    toCommon(d) { const { get } = access(im, d); return { model: COMMON_MODEL, kind: kind === 'drums' ? 'drumkit' : 'patch', name: im.nameField.get(d).trim(), ...TO[kind](d, get), effects: effects(im, d, get), extra: extraOf(kind, d, im.nameAt) }; },
    fromCommon(c, base) {
      const r = emptyReport(), whole = own(c, kind, r, im.size); if (whole) return whole;
      const d = base?.length === im.size ? Uint8Array.from(base) : im.init(), { set } = access(im, d, r);
      FROM[kind](d, c ?? {}, r, set);
      if (num(c?.amp?.level)) set(...(kind === 'hex' ? ['Layers together', 'Volume of all layers'] : ['Tone', 'Level']), c.amp.level * 127, 'Volume');
      if (kind !== 'drums' && c?.voice?.portamento) { set('Tone', 'Portamento', c.voice.portamento.on ? 1 : 0); set('Tone', 'Portamento time', (c.voice.portamento.time ?? 0) * 127, 'Portamento'); }
      if (num(c?.effects?.reverb?.level)) set('Sends', 'Reverb send', c.effects.reverb.level * 127, 'Reverb send');
      const fx = c?.effects?.modulation ?? c?.effects?.delay;
      if (fx?.type) {
        const kindOf = effectKind(fx.type), at = P.DSP.findIndex((x, i) => i && (x[0] === fx.type || (kindOf && effectKind(x[0]) === kindOf)));
        if (at > 0) { set('DSP effect', 'Type', at); (P.DSP[at][0] === fx.type ? r.mapped : r.approximated).push(`Effect ${fx.type} as ${P.DSP[at][0]}`); } else r.dropped.push(`Effect ${fx.type}`);
      }
      im.nameField.set(d, cleanName(c?.name)); return { data: d, report: tidy(r) };
    },
  };
}

// ---------------------------------------------------------------- stage setups
const bySection = new Map(P.STAGE.params.map((p) => [`${p.section}|${p.group}|${p.label}`, p]));
const at = (i, group, label) => bySection.get(`p${i}|${group}|${label}`);
export const stageTranslator = {
  toCommon(d) {
    const g = (i, group, label) => readParam(d, at(i, group, label)), K = 'Keyboard zone', tempo = readParam(d, bySection.get('common|Performance|Tempo'));
    const parts = P.PARTS.map((name, i) => { const z = i < 4; return { on: !!g(i, 'Sound', 'Part on') && (!z || !!g(i, K, 'Zone on')), channel: i, program: g(i, 'Sound', 'Tone number'), name, level: u(g(i, 'Sound', 'Volume')), pan: bip(g(i, 'Sound', 'Pan')), transpose: g(i, 'Sound', 'Coarse tune') + (z ? g(i, K, 'Transpose') + 12 * g(i, K, 'Octave') : 0), fine: Math.round((g(i, 'Sound', 'Fine tune') * 100) / 512), low: z ? g(i, K, 'Lowest key') : 0, high: z ? g(i, K, 'Highest key') : 127 }; });
    return { model: COMMON_MODEL, kind: 'performance', name: P.STAGE.nameField.get(d).trim(), keyMode: 'multi', parts, tempo, extra: extraOf('stage', d, P.STAGE.nameAt) };
  },
  fromCommon(c, base) {
    const r = emptyReport(), whole = own(c, 'stage', r, P.STAGE.size); if (whole) return whole;
    const d = base?.length === P.STAGE.size ? Uint8Array.from(base) : P.STAGE.init(), set = (i, group, label, v) => { if (num(v)) writeParam(d, at(i, group, label), v); };
    const parts = (c.parts ?? []).filter((p) => p && p.on !== false);
    parts.slice(0, 16).forEach((p, i) => {
      set(i, 'Sound', 'Part on', 1); if (num(p.level)) set(i, 'Sound', 'Volume', p.level * 127); if (num(p.pan)) set(i, 'Sound', 'Pan', p.pan * 63); set(i, 'Sound', 'Coarse tune', p.transpose); if (num(p.fine)) set(i, 'Sound', 'Fine tune', (p.fine * 512) / 100);
      if (i < 4) { set(i, 'Keyboard zone', 'Zone on', 1); set(i, 'Keyboard zone', 'Lowest key', p.low); set(i, 'Keyboard zone', 'Highest key', p.high); }
    });
    if (num(c.tempo)) { writeParam(d, bySection.get('common|Performance|Tempo'), c.tempo); r.mapped.push('Tempo'); }
    if (parts.length) { r.mapped.push('Parts: keys, volume, pan, transpose'); r.approximated.push('Tones left to choose (another instrument\'s program numbers do not apply)'); }
    if (parts.length > 16) r.dropped.push(`${parts.length - 16} part(s) beyond sixteen`);
    P.STAGE.nameField.set(d, cleanName(c.name)); return { data: d, report: tidy(r) };
  },
};
