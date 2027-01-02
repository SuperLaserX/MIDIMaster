// Casio MZ-X500 and MZ-X300 <-> the shared model of the Head Library. A sound carries its bytes and comes back whole. The document has no wave
// numbers: a sound of another unit brings its filter, envelopes and tuning, the waves stay as they are in the unit.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as P from './casio-mz-x-params.js';
import * as MIX from './casio-mz-x-parts.js';

const FAMILY = 'casio-mz-x', num = (v) => typeof v === 'number' && Number.isFinite(v), u = (v, max = 127) => Math.max(0, Math.min(1, v / max)), bip = (v, span = 64) => Math.max(-1, Math.min(1, v / span));
const extraOf = (key, d) => ({ family: FAMILY, model: 'casio-mz-x500', [key]: toBase64(d), match: hashBytes(d) });
function own(c, key, size) { if (c?.extra?.family !== FAMILY || !c.extra[key]) return null; const d = fromBase64(c.extra[key]); if (d.length !== size) return null; const r = emptyReport(); r.mapped.push('every setting'); return { data: d, report: r }; }
const LFO = ['sine', 'triangle', 'saw-up', 'saw-down', 'pulse', 'square', 'pulse'], LFO_AT = { sine: 0, triangle: 1, 'saw-up': 2, saw: 3, 'saw-down': 3, pulse: 4, square: 5 };
const FILTER = ['lpf', 'hpf', 'bpf', 'lpf', 'lpf'], FILTER_AT = { lpf: 0, hpf: 1, bpf: 2 };
function access(im, d, r) {
  const map = (im.byLabel ??= new Map(im.params.map((p) => [`${p.group}|${p.label}`, p]))), find = (g, l) => { const p = map.get(`${g}|${l}`); if (!p) throw new Error(`no setting ${g} ${l}`); return p; };
  return { get: (g, l) => P.readParam(d, find(g, l)), set: (g, l, v, what) => { if (!num(v)) return; P.writeParam(d, find(g, l), v); if (what) r.mapped.push(what); } };
}
const lost = (c, r) => { if ((c.osc ?? []).some((x) => x && x.on !== false)) r.dropped.push('Oscillator waves: the MZ-X document has no wave numbers'); };

const TO = {
  tone: (g) => ({
    voice: { mode: 'poly', octave: g('Tone', 'Octave'), portamento: { on: !!g('Portamento', 'Portamento'), time: u(g('Portamento', 'Time')) } }, amp: { level: u(g('Tone', 'Level')) },
    filter: { type: 'lpf', cutoff: u(g('Filter', 'Cutoff') + 128, 255), resonance: u(g('Filter', 'Resonance') + 128, 255), envDepth: u(g('Filter', 'Envelope depth')) }, pitch: { lfo1: bip(g('Pitch LFO', 'Depth')) },
    lfo: [{ ...(LFO[g('Pitch LFO', 'Waveform')] ? { wave: LFO[g('Pitch LFO', 'Waveform')] } : {}), rate: u(g('Pitch LFO', 'Rate') + 64) }], velocity: { on: true, depths: { amp: bip(g('Amp', 'Velocity sense'), 63), cutoff: bip(g('Filter', 'Velocity sense'), 63) } },
    effects: g('Sends', 'Reverb send') ? { reverb: { type: 'hall', level: u(g('Sends', 'Reverb send')) } } : {},
  }),
  hex: (g) => {
    const l = [1, 2, 3, 4, 5, 6], first = l.find((i) => g(`Layer ${i}: Layer`, 'On')) ?? 1, L = (t) => `Layer ${first}: ${t}`, env = (t) => { const e = L(`${t} envelope`); return { attack: u(g(e, 'Attack time')), decay: u(g(e, 'Decay 1 time')), sustain: u(g(e, 'Decay 3 level')), release: u(g(e, 'Release 1 time')) }; };
    return {
      voice: { mode: g('Layers together', 'Mode') ? 'mono' : 'poly' }, amp: { level: u(g('Layers together', 'Volume of all layers')), env: env('Amp') },
      osc: l.map((i) => ({ on: !!g(`Layer ${i}: Layer`, 'On'), wave: `rom:Hex Layer ${i}`, coarse: g(`Layer ${i}: Pitch`, 'Coarse tune') + 12 * g(`Layer ${i}: Pitch`, 'Octave'), fine: Math.round((g(`Layer ${i}: Pitch`, 'Fine tune') * 100) / 512), level: u(g(`Layer ${i}: Amp`, 'Volume')), low: g(`Layer ${i}: Layer`, 'Lowest key'), high: g(`Layer ${i}: Layer`, 'Highest key') })),
      filter: { type: FILTER[g(L('Filter'), 'Type')] ?? 'lpf', cutoff: u(g(L('Filter'), 'Cutoff')), resonance: u(g(L('Filter'), 'Resonance')), envDepth: u(g(L('Filter'), 'Envelope depth')), env: env('Filter') },
    };
  },
};
const FROM = {
  tone(c, r, set) {
    set('Tone', 'Octave', num(c.voice?.octave) ? Math.max(-2, Math.min(2, c.voice.octave)) : undefined, 'Octave');
    if (num(c.amp?.level)) set('Tone', 'Level', c.amp.level * 127, 'Volume'); if (num(c.filter?.cutoff)) { set('Filter', 'Cutoff', c.filter.cutoff * 255 - 128); r.approximated.push('Cutoff as a change of the tone\'s own'); } if (num(c.filter?.resonance)) set('Filter', 'Resonance', c.filter.resonance * 255 - 128);
    if (c.amp?.env || c.filter?.env) r.dropped.push('Envelopes (the tone keeps its own)');
    if (c.voice?.portamento) { set('Portamento', 'Portamento', c.voice.portamento.on ? 1 : 0); set('Portamento', 'Time', (c.voice.portamento.time ?? 0) * 127, 'Portamento'); }
    const l = c.lfo?.[0]; if (l) { if (l.wave) set('Pitch LFO', 'Waveform', LFO_AT[l.wave] ?? 0); if (num(l.rate)) set('Pitch LFO', 'Rate', l.rate * 127 - 64, 'LFO 1'); } if (num(c.pitch?.lfo1)) set('Pitch LFO', 'Depth', c.pitch.lfo1 * 63);
    if (num(c.velocity?.depths?.amp)) set('Amp', 'Velocity sense', c.velocity.depths.amp * 63); if (num(c.effects?.reverb?.level)) set('Sends', 'Reverb send', c.effects.reverb.level * 127, 'Reverb send');
  },
  hex(c, r, set) {
    const l = (c.osc ?? []).filter((x) => x && x.on !== false);
    for (let i = 0; i < P.LAYERS; i++) {
      const n = `Layer ${i + 1}: `, x = l[i], f = c.filter; if (c.osc) set(`${n}Layer`, 'On', x ? 1 : 0);
      if (x) { set(`${n}Pitch`, 'Octave', 0); set(`${n}Pitch`, 'Coarse tune', x.coarse === 'wide+' ? 24 : x.coarse === 'wide-' ? -24 : x.coarse ?? 0); set(`${n}Pitch`, 'Fine tune', ((x.fine ?? 0) * 512) / 100); set(`${n}Amp`, 'Volume', (x.level ?? 1) * 127, `Oscillator ${i + 1} tuning and level`); set(`${n}Layer`, 'Lowest key', x.low); set(`${n}Layer`, 'Highest key', x.high); }
      for (const [t, e] of [['Filter', f?.env], ['Amp', c.amp?.env]]) if (e) {
        const g = `${n}${t} envelope`, s = (e.sustain ?? 1) * 127; [['Initial level', 0], ['Attack time', (e.attack ?? 0) * 127], ['Attack level', 127], ['Decay 1 time', (e.decay ?? 0) * 127], ['Decay 1 level', s], ['Decay 2 time', 0], ['Decay 2 level', s], ['Decay 3 time', 0], ['Decay 3 level', s], ['Release 1 time', (e.release ?? 0) * 127], ['Release 1 level', 0], ['Release 2 time', 0], ['Release 2 level', 0]].forEach(([k, v]) => set(g, k, v)); if (!i) r.mapped.push(`${t} envelope`);
      }
      if (f) { set(`${n}Filter`, 'Type', FILTER_AT[f.type ?? 'lpf'] ?? 0); if (num(f.cutoff)) set(`${n}Filter`, 'Cutoff', f.cutoff * 127); if (num(f.resonance)) set(`${n}Filter`, 'Resonance', f.resonance * 127); if (num(f.envDepth)) set(`${n}Filter`, 'Envelope depth', Math.max(0, f.envDepth) * 127); }
    }
    if (c.filter) (FILTER_AT[c.filter.type ?? 'lpf'] === undefined ? r.approximated : r.mapped).push(`Filter ${c.filter.type ?? 'lpf'}`); if (l.length > P.LAYERS) r.dropped.push('Oscillators after the sixth'); if (num(c.amp?.level)) set('Layers together', 'Volume of all layers', c.amp.level * 127, 'Volume');
    if (['mono', 'legato'].includes(c.voice?.mode)) set('Layers together', 'Mode', 1, 'One note at a time');
  },
};
export function translator(kind) {
  const im = P.IMAGES[kind], drums = kind === 'drums', nameOf = (d) => (im.nameField ? im.nameField.get(d).trim() : '');
  return {
    toCommon: (d) => ({ model: COMMON_MODEL, kind: drums ? 'drumkit' : 'patch', name: nameOf(d), ...(drums ? { keys: [] } : TO[kind](access(im, d).get)), extra: extraOf(kind, d) }),
    fromCommon(c, base) {
      const whole = own(c, kind, im.size); if (whole) return whole;
      const r = emptyReport(), d = base?.length === im.size ? Uint8Array.from(base) : im.init();
      if (drums) r.dropped.push('Drum sounds: the MZ-X document has no instrument numbers'); else { FROM[kind](c ?? {}, r, access(im, d, r).set); lost(c ?? {}, r); }
      if (im.nameField) im.nameField.set(d, String(c?.name ?? '').replace(/[^ -~]/g, ' ')); return { data: d, report: tidy(r) };
    },
  };
}
export const partsTranslator = {
  toCommon(d) {
    const g = (i, w) => P.readParam(d, MIX.fieldOf(i, w));
    const parts = Array.from({ length: MIX.PARTS }, (_, i) => ({ label: MIX.partName(i), on: !!g(i, 'on'), channel: i, name: g(i, 'own') ? `Bank ${g(i, 'msb')}, program ${g(i, 'prog')}` : '', ...(g(i, 'own') ? { program: { bank: g(i, 'msb') << 7, number: g(i, 'prog') } } : {}), level: (g(i, 'cc7_') * g(i, 'cc11_')) / (127 * 127), pan: bip(g(i, 'cc10_') - 64), transpose: g(i, 'coarse') - 64 }));
    return { model: COMMON_MODEL, kind: 'performance', name: '', keyMode: 'multi', parts, extra: extraOf('parts', d) };
  },
  fromCommon(c, base) {
    const whole = own(c, 'parts', MIX.SIZE); if (whole) return whole;
    const r = emptyReport(), d = Uint8Array.from(base?.length === MIX.SIZE ? base : MIX.init()), set = (i, w, v) => P.writeParam(d, MIX.fieldOf(i, w), v);
    (c?.parts ?? []).forEach((p, n) => {
      if (!p) return; const i = Number.isInteger(p.channel) ? p.channel : n; if (i < 0 || i >= MIX.PARTS) { r.dropped.push(`Part ${n + 1}: the MZ-X has 16 parts`); return; }
      set(i, 'on', p.on === false ? 0 : 1); if (num(p.level)) { set(i, 'cc7_', Math.round(u(p.level, 1) * 127)); set(i, 'cc11_', 127); } if (num(p.pan)) set(i, 'cc10_', 64 + Math.round(bip(p.pan, 1) * 63)); if (num(p.transpose)) set(i, 'coarse', 64 + Math.max(-24, Math.min(24, p.transpose)));
      r.mapped.push(`${MIX.partName(i)}: on, volume, pan, transpose`); if (p.name) r.dropped.push(`${MIX.partName(i)}: the sound ${p.name}`);
    });
    return { data: d, report: tidy(r) };
  },
};
