// Casio CTK / WK / AT pages <-> the shared model of the Head Library (core/mainlib/common.js). Each carries its bytes and comes back
// whole on a keyboard with the same page (family). Also for casio-wk.js, whose pages have the same cards, and casio-mz-translate.js. A tone here is a set of changes of a built-in tone, so another instrument's sound gives few of them.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { fromBase64, toBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, effectKind, hashBytes, tidy } from './translate-helpers.js';
import { FEET, TYPES } from './casio-ctk-data.js';
import { dspType, setDspType } from './casio-ctk-params.js';

const num = (v) => typeof v === 'number' && Number.isFinite(v);
const u = (v, max = 127) => Math.max(0, Math.min(1, v / max)), bip = (v, span = 64) => Math.max(-1, Math.min(1, v / span));
const WAVES = ['sine', 'triangle', 'saw', 'square'], NEAR = { 'triangle-mod': 'triangle', 'saw-up': 'saw', 'saw-down': 'saw', supersaw: 'saw', pulse: 'square' };

/** Settings by section, card and label. */
function access(im, d) {
  const map = (im.byLabel ??= new Map(im.params.map((p) => [`${p.section ?? ''}|${p.group}|${p.label}`, p])));
  const find = (group, label, section = '') => { const p = map.get(`${section}|${group}|${label}`); if (!p) throw new Error(`no setting ${section} ${group} ${label}`); return p; };
  return { has: (group, label, section = '') => map.has(`${section}|${group}|${label}`), get: (...a) => readParam(d, find(...a)), set: (group, label, v, section) => { if (!num(v)) return; const p = find(group, label, section); writeParam(d, p, p.options ? v : clamp(v, p.min, p.max)); } };
}
/** key: the page; family: units whose pages hold the same bytes. */
export const wrap = (key, im, family, to, from) => ({
  toCommon(d) { return { model: COMMON_MODEL, name: im.nameField?.get(d).trim() ?? '', ...to(d, access(im, d)), extra: { family, model: family, [key]: toBase64(Uint8Array.from(d)), match: hashBytes(Array.from(d)) } }; },
  fromCommon(c, base) {
    const r = emptyReport(), own = c?.extra?.family === family && c.extra[key] ? fromBase64(c.extra[key]) : null;
    if (own?.length === im.size) { r.mapped.push('every setting'); return { data: own, report: r }; }
    const d = base?.length === im.size ? Uint8Array.from(base) : im.init();
    from(d, c ?? {}, r, access(im, d)); im.nameField?.set(d, String(c?.name ?? '').replace(/[^ -~]/g, ' ')); return { data: d, report: tidy(r) };
  },
});

/** waves: the vibrato's waveforms in the unit's order. */
export const toneTranslator = (im, { family = 'casio-ctk', waves = WAVES } = {}) => wrap('tone', im, family, (_d, { get, has }) => ({
  kind: 'patch', voice: { mode: 'poly', octave: get('Level and pitch', 'Octave') }, filter: { type: 'lpf', cutoff: u(get('Sound', 'Cutoff') + 64), ...(has('Sound', 'Resonance') ? { resonance: u(get('Sound', 'Resonance') + 64) } : {}) },
  amp: { level: u(get('Level and pitch', 'Volume')) }, lfo: [{ wave: waves[get('Vibrato', 'Waveform')] ?? 'sine', rate: u(get('Vibrato', 'Rate') + 64), fade: u(get('Vibrato', 'Delay') + 64) }], pitch: { lfo1: bip(get('Vibrato', 'Depth')) },
  velocity: { on: true, depths: { amp: bip(get('Level and pitch', 'Touch sense'), 63) } }, effects: { reverb: { type: 'hall', level: u(get('Sends', 'Reverb send')) }, chorus: { type: 'chorus', level: u(get('Sends', 'Chorus send')) } },
}), (_d, c, r, { set, has }) => {
  const did = (t) => r.mapped.push(t), near = (t) => r.approximated.push(t);
  if (c.osc?.length) r.dropped.push('Oscillators (choose a tone on the unit)');
  if (num(c.voice?.octave)) { set('Level and pitch', 'Octave', c.voice.octave); did('Octave'); }
  if (num(c.filter?.cutoff)) { set('Sound', 'Cutoff', c.filter.cutoff * 127 - 64); near('Cutoff as a change of the tone\'s own'); }
  if (num(c.filter?.resonance)) { if (has('Sound', 'Resonance')) { set('Sound', 'Resonance', c.filter.resonance * 127 - 64); near('Resonance as a change of the tone\'s own'); } else r.dropped.push('Resonance'); }
  if (c.filter?.env) r.dropped.push('Filter envelope');
  const e = c.amp?.env; if (e) { if (num(e.attack)) set('Sound', 'Attack time', e.attack * 63); if (num(e.release)) set('Sound', 'Release time', e.release * 127 - 64); near('Attack and release as changes of the tone\'s own'); r.dropped.push('Decay and sustain'); }
  if (num(c.amp?.level)) { set('Level and pitch', 'Volume', c.amp.level * 127); did('Volume'); }
  const l = c.lfo?.[0]; if (l) { if (l.wave) set('Vibrato', 'Waveform', Math.max(0, waves.indexOf(NEAR[l.wave] ?? l.wave))); if (num(l.rate)) set('Vibrato', 'Rate', l.rate * 127 - 64); near('LFO 1 as the vibrato'); }
  if (num(c.pitch?.lfo1)) { set('Vibrato', 'Depth', c.pitch.lfo1 * 63); did('Vibrato depth'); }
  if (num(c.velocity?.depths?.amp)) { set('Level and pitch', 'Touch sense', c.velocity.depths.amp * 63); did('Touch sense'); }
  if (num(c.effects?.reverb?.level)) { set('Sends', 'Reverb send', c.effects.reverb.level * 127); did('Reverb send'); }
  const ch = c.effects?.chorus ?? (effectKind(c.effects?.modulation?.type) === 'chorus' ? c.effects.modulation : null); if (num(ch?.level)) { set('Sends', 'Chorus send', ch.level * 127); did('Chorus send'); }
  if (!r.mapped.length && !r.approximated.length) near('A tone without changes');
});

const RATIO = [0.5, 1.5, 1, 2, 3, 4, 5, 6, 8];
export const organTranslator = (im, bars, family = 'casio-ctk') => wrap('organ', im, family, (_d, { get }) => ({
  kind: 'patch', voice: { mode: 'poly' }, osc: FEET.map((f, i) => ({ on: get('Drawbars', f) > 0, wave: 'sine', coarse: Math.round(12 * Math.log2(RATIO[i])), fine: 0, level: get('Drawbars', f) / bars })),
}), (_d, c, r, { set }) => {
  const l = (c.osc ?? []).filter((x) => x && x.on !== false); if (!l.length) { r.approximated.push('The drawbars stay as they are'); return; }
  FEET.forEach((f) => set('Drawbars', f, 0));
  for (const x of l) {
    const semi = num(x.coarse) ? x.coarse : 0, at = RATIO.reduce((best, q, i) => (Math.abs(12 * Math.log2(q) - semi) < Math.abs(12 * Math.log2(RATIO[best]) - semi) ? i : best), 0);
    set('Drawbars', FEET[at], Math.max(1, (x.level ?? 1) * bars));
  }
  r.approximated.push('Oscillators as drawbars of the nearest pitch');
  if (c.filter) r.dropped.push('Filter'); if (c.amp?.env) r.dropped.push('Envelopes');
});

/** The parts of a DSP type as effects of the shared model. */
export const dspTranslator = (im) => {
  return wrap('dsp', im, 'casio-ctk', (d) => {
    const effects = {}, type = dspType(im, d);
    for (const name of (type?.name ?? '').split(' - ').filter(Boolean)) { const kind = effectKind(name); effects[kind === 'delay' ? 'delay' : name === 'Reflection' ? 'reverb' : 'modulation'] ??= { type: name, level: 1 }; }
    return { kind: 'effect', effects };
  }, (d, c, r) => {
    const l = [c.effects?.modulation, c.effects?.chorus, c.effects?.delay, c.effects?.reverb].filter((x) => x?.type && (x.level ?? 1) > 0), of = (name) => effectKind(name);
    let found = null;
    for (const x of l) { const exact = TYPES.find((q) => q.name === x.type), kind = of(x.type), near = kind === 'reverb' ? TYPES.find((q) => q.name === 'Reflection') : TYPES.find((q) => !q.name.includes(' - ') && kind !== 'other' && of(q.name) === kind); if (exact ?? near) { found = [x, exact ?? near, !!exact]; break; } }
    if (found) { setDspType(im, d, found[1]); r[found[2] ? 'mapped' : 'approximated'].push(`Effect ${found[0].type} as ${found[1].name}`); r.dropped.push('Other effects and their settings'); } else r.approximated.push('No effect of a kind this DSP has');
  });
};

/** count: the parts; first: the part that takes the first one of another instrument; fine: the steps of 100 cents in "Fine tuning". */
export const mixerTranslator = (im, partTitle, { family = 'casio-ctk', count = 32, first = 16, fine = 512 } = {}) => wrap('mixer', im, family, (_d, { get }) => ({
  kind: 'performance', keyMode: 'multi',
  parts: Array.from({ length: count }, (_, i) => { const s = `p${i}`; return { on: !!get('Part', 'On', s), channel: i % 16, program: get('Part', 'Tone number', s), name: partTitle(i), level: u(get('Part', 'Volume', s)), pan: bip(get('Part', 'Pan', s), 63), transpose: get('Pitch', 'Coarse tuning', s), fine: Math.round((get('Pitch', 'Fine tuning', s) * 100) / fine) }; }),
}), (_d, c, r, { set }) => {
  const parts = (c.parts ?? []).filter((p) => p && p.on !== false);
  parts.slice(0, 16).forEach((p, i) => { const s = `p${first + i}`; set('Part', 'On', 1, s); if (num(p.level)) set('Part', 'Volume', p.level * 127, s); if (num(p.pan)) set('Part', 'Pan', p.pan * 63, s); set('Pitch', 'Coarse tuning', p.transpose, s); if (num(p.fine)) set('Pitch', 'Fine tuning', (p.fine * fine) / 100, s); });
  if (parts.length) { r.mapped.push('Parts: volume, pan, transpose'); r.approximated.push('Tones left to choose (another instrument\'s numbers do not apply)'); } else r.approximated.push('The mixer stays as it is');
  if (parts.length > 16) r.dropped.push(`${parts.length - 16} part(s) beyond sixteen`);
  if (parts.some((p) => num(p.low) || num(p.high))) r.dropped.push('Key ranges');
});
