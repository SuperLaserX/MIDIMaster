// Nord Wave programs <-> the shared synth model (core/mainlib/common.js). A program translates as the slot in focus.
// Between two Waves everything comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, nearestName } from './translate-helpers.js';
import * as D from './clavia-nordwave-data.js';
import { FM, WAVETABLES, MISC } from './clavia-nordwave-texts.js';
import { DESTS } from './clavia-nordwave-params.js';

const FAMILY = 'clavia-nordwave', F = D.FIELDS;
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const lim = (v) => Math.max(-1, Math.min(1, v));
const semi = (v) => (v === 'wide+' ? 24 : v === 'wide-' ? -24 : Number(v) || 0);
const isRom = (o) => /^(rom|sample):/.test(o?.wave || ''), bare = (w) => String(w).replace(/^(rom|sample):/, '');
const LFO1 = ['triangle', 'saw', 'square', 'sample-hold', 'random'];
const SMOOTH = { square: 2, saw: 1, 'sample-hold': 3, random: 4 };
const AMOUNTS = { cutoff: 'freq', resonance: 'res', 'filter envelope': 'filEnv', level: 'level', mix: 'mix', pulseWidth: 'shape1' };
const CATS = ['keyboards', 'synth-bass', 'wind', 'drums', 'other-synth', 'synth-fx', 'hard-lead', 'organ', 'soft-pad', 'ac-piano', 'plucked', 'strings', 'other-synth', 'vox', 'none', 'none', 'none'];
/** The Head Library category of a program. */
export const programCategory = (d) => CATS[d[32]] ?? 'none';

const sines = (w) => MISC.indexOf(w) >= 3 && MISC.indexOf(w) <= 5;
export function programToCommon(d) {
  const s = D.SLOTS[D.read(d, 'focus')], g = (id) => D.read(d, id + s), P = (id) => D.read(d, id);
  const dest = (k) => (g(`${k}Dest`) > 6 ? '' : DESTS[k][g(`${k}Dest`)]);
  const to = (k, ...l) => (l.includes(dest(k)) ? unit(g(`${k}Amt`)) : 0);
  const modAmt = lim((g('modAmt') - 64) / 63), bend = (...l) => (l.includes(dest('mod')) ? modAmt : 0);
  const osc = (n) => {
    const w = g(`wave${n}`), shape = unit(g(`shape${n}`)), sync = n === 1 && !!g('sync') && [0, 4, 5].includes(w), base = { coarse: n === 2 ? g('semi') - 24 : 0, fine: n === 2 ? Math.round(((g('fine') - 64) * 50) / 64) : 0, sync };
    if (w === 0) return { ...base, wave: 'pulse', pulseWidth: sync ? 0 : shape, pwmDepth: Math.max(to('lfo1', `Shape ${n}`, 'Shape 1+2'), n === 1 ? to('lfo2', 'Shape 1') : 0), ...(sync ? { control1: shape } : {}) };
    if (w >= 4) return { ...base, wave: w === 4 ? 'triangle' : 'saw', control1: shape };
    if (w === 2) { const k = g(`fm${n}`); return { ...base, wave: g(`shape${n}`) ? `rom:${FM[k]}` : 'sine', control1: shape }; }
    if (n === 1) { const m = MISC[Math.min(g('misc1'), 6)]; return w === 1 ? { ...base, wave: `rom:${WAVETABLES[Math.min(g('table1'), 61)]}` } : { ...base, wave: /Noise/.test(m) ? 'noise' : sines(m) && !g('shape1') ? 'sine' : `rom:${m}`, control1: shape }; }
    return { ...base, wave: w === 1 ? `sample:Sample ${g('sample2') + 1}` : `sample:Sampled Wave ${g('misc2') + 1}` };
  };
  const mix = g('mix') === 64 ? 0.5 : unit(g('mix')), env = (k) => ({ attack: unit(g(`${k}A`)), decay: unit(g(`${k}D`)), sustain: unit(g(`${k}S`)), release: unit(g(`${k}R`)) });
  const depths = (n) => Object.fromEntries(Object.entries(AMOUNTS).map(([k, id]) => [k, lim(D.getBits(d, F[id + s].morph[n]) / 127)]).filter(([, v]) => v));
  const wheel = depths(0), vel = depths(1), fx = {}, chorus = g('chorus');
  if (chorus) fx.modulation = { type: 'chorus', level: chorus / 3 };
  if (P('delOn')) fx.delay = { type: P('stereo') ? 'ping-pong' : 'delay', time: 1 - P('tempo') / 65535, feedback: P('feedback') / 4, level: unit(P('delAmt')) };
  if (P('ampOn')) fx.distortion = { type: 'amp', level: unit(P('drive')) };
  if (P('verbOn')) fx.reverb = { type: ['room', 'stage', 'stage', 'hall', 'hall'][P('verb')] || 'room', level: unit(P('wet')) };
  if (g('filVel')) vel['filter envelope'] = 1;
  const pitched = dest('mod').startsWith('Osc ') && !/M/.test(dest('mod'));
  return {
    model: COMMON_MODEL, kind: 'patch', name: D.nameOf(d),
    voice: { mode: ['poly', 'legato', 'mono'][g('mono')] || 'poly', portamento: { on: g('glide') > 0, time: unit(g('glide')) }, octave: g('octave') - 2 },
    osc: [{ on: mix < 1, level: Math.min(1, 2 * (1 - mix)), ...osc(1) }, { on: mix > 0, level: Math.min(1, 2 * mix), ...osc(2) }],
    mix: { balance: 2 * mix - 1, crossMod: g('oscMod') ? unit(g('oscModAmt')) : 0 },
    pitch: { lfo1: to('lfo1', 'Osc 2'), lfo2: to('lfo2', 'Osc 1', 'Osc 1+2', 'Osc 2'), envDepth: pitched ? modAmt : 0, env: { attack: unit(g('modA')), decay: unit(g('modD')) }, target: dest('mod') === 'Osc 2' ? 'osc2' : 'osc1+2' },
    filter: { type: ['lpf', 'hpf', 'bpf', 'comb', 'multi', 'formant'][g('filter')] || 'lpf', slope: g('slope') ? 12 : 24, cutoff: unit(g('freq')), resonance: unit(g('res')), keyTrack: g('track') / 3, envDepth: unit(g('filEnv')) || bend('Filter'), lfo1: to('lfo1', 'Filter'), lfo2: to('lfo2', 'Filter'), env: env('fil') },
    amp: { level: unit(g('level')), lfo1: 0, lfo2: 0, pan: to('lfo1', 'Pan') ? 'auto' : 'off', env: env('amp') },
    lfo: ['lfo1', 'lfo2'].map((k) => ({ wave: LFO1[g(`${k}Wave`)], rate: unit(g(`${k}Rate`)) })),
    tone: { bass: lim((g('bass') - 64) / 63), treble: lim((g('treble') - 64) / 63) },
    velocity: { on: Object.keys(vel).length > 0, depths: vel }, ...(Object.keys(wheel).length ? { controller: { depths: wheel } } : {}), effects: fx,
    extra: { family: FAMILY, model: FAMILY, match: hashBytes(d), program: toBase64(d) },
  };
}

export function programFromCommon(c, base) {
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) {
    const whole = fromBase64(c.extra.program);
    if (whole.length === D.SIZE) { r.mapped.push('the whole program (the same instrument)'); return { data: whole, report: tidy(r), choices: [] }; }
  }
  const d = Uint8Array.from(base?.length === D.SIZE ? base : D.initProgram());
  D.write(d, 'layer', 0); D.write(d, 'focus', 0); D.write(d, 'chordOn', 0);
  for (const f of Object.values(F)) if (f.slot === 'A') for (const m of f.morph || []) D.setBits(d, m, 0);
  const set = (id, v, what) => { if (!num(v)) return; D.write(d, F[id] ? id : `${id}A`, v); if (what) r.mapped.push(what); };
  const U = (id, v, what) => { if (num(v)) set(id, fromUnit(v), what); };
  const tuned = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), pitched = tuned.filter((o) => o.wave !== 'noise');
  // oscillator 1 alone has wave tables, noise and sync; oscillator 2 alone has a pitch of its own
  const first = (o) => (o.sync || o.wave === 'noise' ? 2 : 0) + (isRom(o) && !FM.includes(bare(o.wave)) ? 1 : 0);
  let [a, b] = tuned;
  if (a && b && first(b) > first(a)) [a, b] = [b, a];
  const wave = (n, o) => {
    const w = o.wave || 'saw', shape = (v) => U(`shape${n}`, v ?? 0), put = (k) => set(`wave${n}`, k);
    if (isRom(o)) {
      const name = bare(w), fm = FM.indexOf(name), misc = n === 1 ? MISC.indexOf(name) : -1;
      if (fm >= 0) { put(2); set(`fm${n}`, fm); shape(o.control1); r.mapped.push(`Waveform ${n}`); return; }
      if (misc >= 0) { put(3); set('misc1', misc); shape(o.control1); r.mapped.push('Waveform 1'); return; }
      if (n === 1) {
        const same = WAVETABLES.indexOf(name), pick = same >= 0 ? same : Math.max(0, /organ|drawb/i.test(name) ? 0 : /\be\.?p\b|rhod|tine|wurl/i.test(name) ? 9 : /bell|glock|vibe/i.test(name) ? 13 : /clav/i.test(name) ? 29 : nearestName(name, WAVETABLES));
        put(1); set('table1', pick); if (same >= 0) r.mapped.push('Waveform 1'); else r.approximated.push(`${name} → ${WAVETABLES[pick]}`);
        return;
      }
      put(5); shape(0); r.approximated.push(`${name} → Saw`);
      return;
    }
    if (w === 'noise') { if (n === 1) { put(3); set('misc1', 0); shape(o.control1 ?? 1); r.mapped.push('Noise'); } else { put(5); shape(0); r.approximated.push('Noise → Saw'); } return; }
    if (w === 'sine') { put(2); set(`fm${n}`, 0); shape(0); r.mapped.push(`Waveform ${n}`); return; } // one operator without feedback
    const k = { pulse: 0, square: 0, triangle: 4, 'triangle-mod': 4, saw: 5, supersaw: 5 }[w];
    put(k ?? 5); if (n === 1) set('sync', o.sync && k !== undefined ? 1 : 0); else if (o.sync) r.dropped.push('Sync of oscillator 2');
    shape(o.sync && n === 1 ? o.control1 ?? 0.3 : k === 0 ? o.pulseWidth : o.control1);
    (['pulse', 'square', 'triangle', 'saw'].includes(w) ? r.mapped : r.approximated).push(`Waveform ${n}`);
  };
  if (a) {
    set('sync', 0); wave(1, a);
    if (b) {
      wave(2, b);
      const gap = semi(b.coarse) - semi(a.coarse), at = Math.max(-24, Math.min(24, gap));
      set('semi', at + 24, 'Oscillator 2 pitch'); if (at !== gap) r.approximated.push('Oscillator 2 pitch over two octaves');
      const cents = Math.max(-50, Math.min(50, (b.fine || 0) - (a.fine || 0))); set('fine', cents < 0 ? 64 + Math.round((cents * 64) / 50) : 64 + Math.round((cents * 63) / 50));
      const la = a.level ?? 1, lb = b.level ?? 1; set('mix', la === lb ? 64 : fromUnit(la >= lb ? lb / la / 2 : 1 - la / lb / 2), 'Mix');
    } else set('mix', 0);
    const extra = tuned.filter((o) => o !== a && o !== b); if (extra.length) r.dropped.push(`${extra.length} oscillator${extra.length > 1 ? 's' : ''} beyond two`);
    const shift = pitched.length ? semi(a.coarse) : 0, oct = Math.max(-2, Math.min(2, Math.round((c.voice?.octave || 0) + shift / 12)));
    set('octave', oct + 2, 'Octave'); if (shift % 12) r.dropped.push('Pitch of oscillator 1 (octaves only)');
  }
  const cross = c.mix?.crossMod || 0;
  set('oscMod', cross > 0 && b ? 1 : 0); if (cross > 0 && b) U('oscModAmt', cross, 'Osc mod');
  if (c.mix?.ring) r.dropped.push('Ring modulation');
  const v = c.voice || {};
  if (v.mode) set('mono', { legato: 1, mono: 2, unison: 2 }[v.mode] ?? 0, 'Play mode');
  if (v.unisonDetune) r.dropped.push('Unison');
  if (v.portamento) U('glide', v.portamento.on === false ? 0 : v.portamento.time ?? 0, 'Glide');
  const env = (e, k, what) => { if (!e) return; U(`${k}A`, e.attack ?? 0, what); U(`${k}D`, e.decay ?? 0); U(`${k}S`, e.sustain ?? 1); U(`${k}R`, e.release ?? 0); };
  const f = c.filter, lfos = { lfo1: null, lfo2: null };
  const free = (k, name, x) => { if (!x) return; const i = DESTS[k].indexOf(name); if (i < 0 || lfos[k]) r.dropped.push(`${k.toUpperCase()} to ${name}`); else { lfos[k] = name; set(`${k}Dest`, i); U(`${k}Amt`, Math.abs(x), `${k.toUpperCase()} to ${name}`); } };
  let negative = 0;
  if (f) {
    if (f.type || f.slope) { const t = { hpf: 1, bpf: 2, comb: 3, multi: 4, formant: 5, vocal: 5 }[f.type]; set('filter', t ?? 0); set('slope', (f.slope ?? 24) > 18 ? 0 : 1); (t !== undefined || !f.type || /^lpf/.test(f.type) ? r.mapped : r.approximated).push('Filter type'); }
    U('freq', f.cutoff, 'Filter frequency'); U('res', f.resonance, 'Resonance');
    if (num(f.keyTrack)) set('track', Math.round(Math.max(0, Math.min(1, f.keyTrack)) * 3), 'Keyboard track');
    if (num(f.envDepth)) { negative = f.envDepth < 0 ? f.envDepth : 0; U('filEnv', Math.max(0, f.envDepth), 'Filter envelope'); }
    env(f.env, 'fil', 'Filter envelope times'); free('lfo1', 'Filter', f.lfo1); free('lfo2', 'Filter', f.lfo2);
  }
  const p = c.pitch || {}, target = p.target === 'osc2' ? 'Osc 2' : 'Osc 1+2';
  free('lfo1', target, p.lfo1); free('lfo2', target, p.lfo2); // LFO 1 reaches oscillator 2 only
  if (c.osc?.[0]?.pwmDepth) free('lfo1', 'Shape 1', c.osc[0].pwmDepth);
  for (const k of ['lfo1', 'lfo2']) if (!lfos[k]) set(`${k}Amt`, 0);
  const bipolar = (x) => (x < 0 ? 64 + Math.round(x * 64) : 64 + Math.round(x * 63));
  set('modAmt', 64);
  if (p.envDepth) { set('modDest', DESTS.mod.indexOf(target)); set('modAmt', bipolar(lim(p.envDepth)), 'Pitch envelope'); U('modA', p.env?.attack ?? 0); U('modD', p.env?.decay ?? 0); if (negative) r.dropped.push('Inverted filter envelope'); } else if (negative) {
    set('modDest', DESTS.mod.indexOf('Filter')); set('modAmt', bipolar(lim(negative)), 'Inverted filter envelope (Mod Envelope)'); U('modA', f.env?.attack ?? 0); U('modD', f.env?.decay ?? 0); r.approximated.push('Sustain of the inverted envelope');
  }
  (c.lfo || []).slice(0, 2).forEach((l, i) => { if (!l) return; U(`lfo${i + 1}Rate`, l.rate, `LFO ${i + 1}`); if (l.wave) set(`lfo${i + 1}Wave`, SMOOTH[l.wave] ?? 0); });
  if (c.lfo?.length > 2) r.dropped.push('LFO 3 and up');
  if (c.amp) { U('level', c.amp.level, 'Level'); env(c.amp.env, 'amp', 'Amp envelope'); if (c.amp.lfo1 || c.amp.lfo2) r.dropped.push('Tremolo'); if (c.amp.pan === 'auto') free('lfo1', 'Pan', 0.5); }
  const EQ = (x) => bipolar(lim(x)); if (num(c.tone?.bass)) set('bass', EQ(c.tone.bass), 'Bass'); if (num(c.tone?.treble)) set('treble', EQ(c.tone.treble), 'Treble');
  const morph = (n, depths, what) => { for (const [k, x] of Object.entries(depths || {})) { const id = AMOUNTS[k]; if (!num(x) || !x) continue; if (!id) { r.dropped.push(`${what} to ${k}`); continue; } D.setBits(d, F[`${id}A`].morph[n], Math.round(lim(x) * 127)); r.mapped.push(`${what} to ${k}`); } };
  morph(0, c.controller?.depths, 'Wheel');
  if (c.velocity?.on !== false) morph(1, c.velocity?.depths, 'Velocity');
  set('filVel', 0); set('chorus', 0);
  for (const id of ['delOn', 'ampOn', 'verbOn']) set(id, 0);
  for (const [k, e] of Object.entries(c.effects || {})) {
    if (!e || (e.level ?? 0) <= 0) continue;
    const t = String(e.type || k).toLowerCase(), what = `Effect ${t}`;
    if (/delay|echo|ping/.test(t) || k === 'delay') { set('delOn', 1, what); U('delAmt', e.level); if (num(e.feedback)) set('feedback', Math.round(e.feedback * 4)); if (num(e.time)) set('tempo', (1 - e.time) * 65535); set('stereo', /ping|stereo/.test(t) ? 1 : 0); } else if (/rev|hall|room|plate|stage/.test(t) || k === 'reverb') { set('verbOn', 1, what); U('wet', e.level); set('verb', /hall|plate/.test(t) ? 4 : /stage/.test(t) ? 2 : 0); } else if (/chor|ensemble/.test(t)) set('chorus', Math.max(1, Math.round(e.level * 3)), what); else if (/dist|drive|fuzz|amp/.test(t)) { set('ampOn', 1, what); U('drive', e.level); } else r.dropped.push(`Effect ${e.type || k}`);
  }
  return { data: D.withName(d, c.name || 'Untitled'), report: tidy(r), choices: [] };
}
