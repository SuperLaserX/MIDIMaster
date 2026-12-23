// Nord Stage 2 programs and synth sounds <-> the shared synth model (core/mainlib/common.js). A program translates as its
// main section: the synth, the piano or the organ that is on in the slot in focus. Between two Stage 2 everything comes
// back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, nearestName } from './translate-helpers.js';
import * as D from './clavia-nordstage2-data.js';
import { FM, WAVETABLES } from './clavia-nordstage2-texts.js';
import { PIANOS } from './clavia-nordstage2-params.js';

const FAMILY = 'clavia-nordstage2', F = D.SOUND_FIELDS;
const SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36], VOX = [-12, 0, 12, 24];
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const semi = (v) => (v === 'wide+' ? 24 : v === 'wide-' ? -24 : Number(v) || 0);
const isRom = (o) => /^(rom|sample):/.test(o?.wave || ''), bare = (w) => String(w).replace(/^(rom|sample):/, '');
const WAVE = ['triangle', 'saw', 'pulse'], LFO = ['square', 'saw', 'triangle', 'sample-hold'];

// ---- synth sound
export function soundToCommon(d) {
  const g = (id) => D.read(d, id, F), kind = g('kind'), n = g('wave'), shape = unit(g('shape'));
  let osc, crossMod = 0;
  if (kind < 3) {
    const one = { on: true, wave: WAVE[kind], coarse: 0, fine: 0, level: 1, sync: n === 3, ...(n === 3 ? { control1: shape } : {}), ...(kind === 2 ? { pulseWidth: n === 1 ? shape : 0 } : n === 1 ? { control1: shape } : {}) };
    osc = n === 2 ? [one, { ...one, coarse: g('pitch') - 12 }] : [one];
  } else if (kind === 4) {
    const ratio = /\d+(?::\d+)+/.exec(FM[n])?.[0].split(':').map(Number) || [1], carrier = ratio[ratio.length - 1];
    osc = ratio.slice().reverse().map((x) => ({ on: true, wave: 'sine', coarse: Math.round(12 * Math.log2(x / carrier)), fine: 0, level: 1 }));
    crossMod = shape;
  } else osc = [{ on: true, wave: kind === 3 ? `sample:Sample ${n + 1}` : `rom:${WAVETABLES[n] ?? WAVETABLES[0]}`, coarse: 0, fine: 0, level: 1, control1: shape }];
  const env = (k) => { const hold = g(`${k}D`) === 127; return { attack: unit(g(`${k}A`)), decay: hold ? 0 : unit(g(`${k}D`)), sustain: hold ? 1 : 0, release: unit(g(`${k}R`)) }; };
  const uni = g('unison'), two = (id) => (g(id) > 64 ? Math.max(0, g(id) - 65) / 62 : -(62 - Math.min(62, g(id))) / 62), mod = two('freqEnv'), type = g('filter');
  const vel = {}, wheel = {};
  if (g('ampVel')) vel.level = 1;
  if (mod < 0) vel.cutoff = -mod;
  for (const [k, id] of [['cutoff', 'freq'], ['pulseWidth', 'shape']]) { const v = D.getBits(d, F[id].morph[0]); if (v) wheel[k] = Math.max(-1, Math.min(1, v / 127)); }
  return {
    model: COMMON_MODEL, kind: 'patch', name: D.nameOf(d),
    voice: { mode: ['poly', 'legato', 'mono'][g('voice')] || 'poly', portamento: { on: g('glide') > 0, time: unit(g('glide')) }, ...(uni ? { unisonDetune: uni * 5 } : {}) },
    osc, mix: { crossMod }, lfo: [{ wave: LFO[g('lfoWave')], rate: unit(g('lfoRate')) }],
    filter: { type: ['lpf', 'lpf', 'hpf', 'notch', 'bpf'][type] || 'lpf', slope: type === 1 ? 24 : 12, cutoff: unit(g('freq')), resonance: unit(g('res')), keyTrack: g('kbt'), envDepth: Math.max(0, mod), lfo1: unit(g('freqLfo')), env: env('mod') },
    amp: { level: 1, lfo1: 0, lfo2: 0, pan: 'off', env: env('amp') },
    velocity: { on: Object.keys(vel).length > 0, depths: vel }, ...(Object.keys(wheel).length ? { controller: { depths: wheel } } : {}),
    extra: { family: FAMILY, model: FAMILY, match: hashBytes(d), sound: toBase64(d) },
  };
}

const exact = (c, key, size) => {
  if (c.extra?.family !== FAMILY || !c.extra[key]) return null;
  const d = fromBase64(c.extra[key]);
  return d.length === size ? d : null;
};

export function soundFromCommon(c, base) {
  const r = emptyReport(), whole = exact(c, 'sound', D.SOUND_SIZE);
  if (whole) { r.mapped.push('the whole sound (the same instrument)'); return { data: whole, report: tidy(r), choices: [] }; }
  const d = Uint8Array.from(base?.length === D.SOUND_SIZE ? base : D.initSound());
  const set = (id, v, what) => { if (!num(v)) return; D.write(d, id, v, F); if (what) r.mapped.push(what); };
  const U = (id, v, what) => { if (num(v)) set(id, fromUnit(v), what); };
  const all = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), tuned = all.filter((o) => o.wave !== 'noise');
  const o = tuned[0] || all[0], p = tuned[1];
  if (o) {
    const pick = (kind, n, shape) => { set('kind', kind); set('wave', n); U('shape', shape ?? 0); D.setId(d, 's', '', 0, F); };
    const fm = c.mix?.crossMod || 0, w = o.wave || 'saw';
    if (isRom(o)) {
      const name = bare(w), same = WAVETABLES.indexOf(name);
      if (same >= 0) { pick(5, same, o.control1); r.mapped.push('Waveform'); } else {
        const n = Math.max(0, /organ|drawb/i.test(name) ? 0 : /\be\.?p\b|rhod|tine|wurl/i.test(name) ? 9 : /bell|glock|vibe/i.test(name) ? 13 : /clav/i.test(name) ? 29 : nearestName(name, WAVETABLES));
        pick(5, n, 0); r.approximated.push(`${name} → ${WAVETABLES[n]}`);
      }
    } else if (fm > 0 && p && w === 'sine') {
      const ratio = Math.max(1, Math.min(9, Math.round(2 ** (Math.abs(semi(p.coarse) - semi(o.coarse)) / 12))));
      pick(4, ratio, fm); r.mapped.push(`FM ${ratio}:1`);
    } else if (w === 'sine' && !o.sync) { pick(4, 0, 0); r.mapped.push('Sine'); // one operator without feedback
    } else {
      const kind = { saw: 1, supersaw: 1, pulse: 2, square: 2, triangle: 0, 'triangle-mod': 0, sine: 0 }[w] ?? 1, gap = p ? semi(p.coarse) - semi(o.coarse) : 0;
      if (o.sync) pick(kind, 3, o.control1 ?? 0.3);
      else if (p && p.wave === w) { pick(kind, 2, 0); set('pitch', 12 + Math.max(-12, Math.min(12, gap)), 'Second oscillator'); if (Math.abs(gap) > 12) r.approximated.push('Oscillator 2 pitch'); } else if (w === 'pulse' && o.pulseWidth) pick(kind, 1, o.pulseWidth);
      else if (w === 'supersaw') { pick(kind, 1, o.control1 ?? 0.4); set('unison', 3); } else pick(kind, w === 'triangle-mod' ? 1 : 0, o.control1);
      (['saw', 'pulse', 'square', 'triangle'].includes(w) ? r.mapped : r.approximated).push('Waveform');
      if (p && p.wave !== w) r.dropped.push('Oscillator 2 (one waveform per sound)');
    }
    if (all.some((x) => x.wave === 'noise') && tuned.length) r.dropped.push('Noise');
    if (semi(o.coarse) || o.fine) r.dropped.push('Oscillator pitch (a program has an octave shift)');
  }
  const v = c.voice || {};
  if (v.mode) set('voice', { legato: 1, mono: 2 }[v.mode] ?? 0, 'Play mode');
  if (v.mode === 'unison' || num(v.unisonDetune)) set('unison', Math.max(1, Math.min(6, Math.round((v.unisonDetune ?? 10) / 5))), 'Unison');
  if (v.portamento) U('glide', v.portamento.on === false ? 0 : v.portamento.time ?? 0, 'Glide');
  const f = c.filter;
  if (f) {
    if (f.type || f.slope) set('filter', { hpf: 2, notch: 3, bpf: 4 }[f.type] ?? ((f.slope ?? 24) > 18 ? 1 : 0), 'Filter type');
    U('freq', f.cutoff, 'Filter frequency'); U('res', f.resonance, 'Resonance');
    if (num(f.keyTrack)) set('kbt', f.keyTrack >= 0.5 ? 1 : 0, 'Keyboard track');
    if (num(f.envDepth)) { set('freqEnv', 65 + Math.round(Math.abs(f.envDepth) * 62), 'Filter envelope'); if (f.envDepth < 0) r.approximated.push('Inverted filter envelope → upwards'); }
    if (num(f.lfo1)) U('freqLfo', Math.abs(f.lfo1), 'Filter LFO');
    if (f.lfo2) r.dropped.push('Filter LFO 2');
  }
  const env = (e, k, what) => {
    if (!e) return;
    const hold = (e.sustain ?? 1) >= 0.3;
    U(`${k}A`, e.attack ?? 0, what); set(`${k}D`, hold ? 127 : Math.min(126, fromUnit(e.decay ?? 0))); U(`${k}R`, e.release ?? 0);
    if (e.sustain > 0.02 && e.sustain < 0.98) r.approximated.push(`${what} sustain`);
  };
  env(f?.env, 'mod', 'Mod envelope'); env(c.amp?.env, 'amp', 'Amp envelope');
  const l = c.lfo?.[0];
  if (l) { U('lfoRate', l.rate, 'LFO'); if (l.wave) set('lfoWave', { square: 0, saw: 1, 'sample-hold': 3 }[l.wave] ?? 2); }
  if (c.lfo?.length > 1) r.dropped.push('LFO 2');
  if (c.velocity) { const x = c.velocity.on === false ? {} : c.velocity.depths || {}; set('ampVel', x.level ? 1 : 0, 'Velocity'); if (x.cutoff && !f?.envDepth) set('freqEnv', 62 - Math.round(Math.abs(x.cutoff) * 62)); }
  const w = c.controller?.depths?.cutoff;
  if (num(w)) { D.setBits(d, F.freq.morph[0], Math.round(Math.max(-1, Math.min(1, w)) * 127)); r.mapped.push('Wheel to filter'); }
  if (c.tone) r.dropped.push('Bass and treble (the AmpSim of a program has them)');
  return { data: D.withName(d, c.name || 'Untitled'), report: tidy(r), choices: [] };
}

// ---- program
const PARTS = ['organ', 'piano', 'synth'];
/** The section a program is about: on, in the slot in focus (or the other), loudest first. */
function mainOf(d) {
  const first = D.SLOTS[D.read(d, 'focus')];
  for (const s of D.read(d, 'dual') ? [first, first === 'A' ? 'B' : 'A'] : [first]) {
    const on = PARTS.filter((p) => D.read(d, `${p}On${s}`)).sort((a, b) => D.read(d, `${b}Level${s}`) - D.read(d, `${a}Level${s}`));
    if (on.length) return { s, part: on[0] };
  }
  return { s: first, part: 'organ' };
}
const KIND_CATS = ['ac-piano', 'ac-piano', 'el-piano', 'el-piano', 'keyboards', 'keyboards'];
export const programCategory = (d) => { const m = mainOf(d); return m.part === 'organ' ? 'organ' : m.part === 'piano' ? KIND_CATS[D.read(d, `type${m.s}`)] ?? 'ac-piano' : 'other-synth'; };
const FX1 = ['auto-pan', 'tremolo', 'ring', 'wah', 'auto-wah', 'auto-wah'], FX2 = ['phaser', 'phaser', 'flanger', 'vibe', 'chorus', 'chorus'];

export function programToCommon(d) {
  const { s, part } = mainOf(d), g = (id) => D.read(d, id + s), P = (id) => D.read(d, id), me = PARTS.indexOf(part);
  const synth = part === 'synth' ? soundToCommon(D.soundOf(d, s)) : null;
  const organ = () => {
    const l = 'bvf'[P('organ')], two = g(`sel${l.toUpperCase()}`) ? 'II' : 'I';
    if (l === 'f') return [{ on: true, wave: 'rom:Farf organ', coarse: 0, fine: 0, level: 1 }];
    return (l === 'v' ? VOX : SEMIS).map((x, n) => { const v = g(`${l}${n + 1}${two}`); return { on: v > 0, wave: 'sine', coarse: x, fine: 0, level: v / 8 }; });
  };
  const osc = synth ? synth.osc : part === 'organ' ? organ() : [{ on: true, wave: `rom:${PIANOS[g('type')] ?? PIANOS[0]}`, coarse: 0, fine: 0, level: 1 }];
  const use = (k) => g(`${k}On`) && g(`${k}Src`) === me, fx = {}, plain = { lfo1: 0, lfo2: 0, pan: 'off', env: { attack: 0, decay: 0, sustain: 1, release: 0 } };
  if (use('fx2')) fx.modulation = { type: FX2[g('fx2Type')], rate: unit(g('fx2Rate')), level: unit(g('fx2Amt')) };
  if (use('fx1')) fx[fx.modulation ? 'modulation2' : 'modulation'] = { type: FX1[g('fx1Type')], rate: unit(g('fx1Rate')), level: unit(g('fx1Amt')) };
  if (use('del')) fx.delay = { type: g('pong') ? 'ping-pong' : 'delay', time: 1 - unit(g('delRate')), feedback: unit(g('delFb')), level: unit(g('delAmt')) };
  if (use('amp')) fx.distortion = { type: 'amp', level: unit(g('drive')) };
  if (P('rotOn') && P('rotSrc') === me) fx.rotary = { type: 'rotary', level: 1 };
  if (P('verbOn')) fx.reverb = { type: P('verb') > 3 ? 'hall' : 'room', level: unit(P('wet')) };
  return {
    ...(synth || { model: COMMON_MODEL, kind: 'patch' }), name: D.nameOf(d), osc, voice: { ...(synth?.voice || { mode: 'poly' }), octave: g(`${part}Oct`) - 7 },
    amp: { ...(synth?.amp || plain), level: unit(g(`${part}Level`)) }, effects: fx, extra: { family: FAMILY, model: FAMILY, match: hashBytes(d), program: toBase64(d) },
  };
}
const pianoOf = (w) => { const t = bare(w), same = PIANOS.indexOf(t); return same >= 0 ? same : ([[/harpsi/i, 5], [/clav/i, 4], [/wur/i, 3], [/rhod|e\.?\s*p(ia)?no|\bep\b|tine|suitcase/i, 2], [/upright/i, 1], [/piano|pno|grand/i, 0]].find(([re]) => re.test(t)) || [0, -1])[1]; };

export function programFromCommon(c, base) {
  const r = emptyReport(), whole = exact(c, 'program', D.SIZE);
  if (whole) { r.mapped.push('the whole program (the same instrument)'); return { data: whole, report: tidy(r), choices: [] }; }
  let d = Uint8Array.from(base?.length === D.SIZE ? base : D.initProgram());
  D.write(d, 'dual', 0); D.write(d, 'focus', 0);
  const set = (id, v, what) => { if (!num(v)) return; D.write(d, id, v); if (what) r.mapped.push(what); };
  const all = (c.osc || []).filter((o) => o && o.on !== false), rom = all.find(isRom), known = rom && WAVETABLES.includes(bare(rom.wave)), piano = rom && !known ? pianoOf(rom.wave) : -1;
  const sines = all.length > 2 && all.every((o) => o.wave === 'sine') && !c.mix?.crossMod;
  const part = piano >= 0 ? 'piano' : sines || (rom && !known && /organ|drawb/i.test(rom.wave)) ? 'organ' : 'synth';
  for (const p of PARTS) set(`${p}OnA`, p === part ? 1 : 0);
  if (part === 'piano') { set('typeA', piano, 'Piano'); set('mA', 0); D.setId(d, 'p', 'A', 0); if (all.length > 1) r.dropped.push(`${all.length - 1} oscillator(s) beyond the piano`); }
  if (part === 'organ') {
    const bars = Array(9).fill(0); let far = !!rom;
    for (const o of rom ? [] : all) { const [gap, n] = SEMIS.map((x, i) => [Math.abs(x - semi(o.coarse)), i]).sort((a, b) => a[0] - b[0])[0]; far ||= gap > 0; bars[n] = Math.max(bars[n], Math.round(8 * Math.min(1, o.level ?? 1))); }
    if (rom) bars.fill(8, 0, 3);
    set('organ', 0); set('selBA', 0); bars.forEach((v, n) => set(`b${n + 1}IA`, v)); (far ? r.approximated : r.mapped).push('Drawbars');
  }
  if (part === 'synth') {
    const s = soundFromCommon({ ...c, extra: undefined }, D.soundOf(d, 'A'));
    d = D.withSound(d, 'A', s.data); for (const k of ['mapped', 'approximated', 'dropped']) r[k].push(...s.report[k]);
  } else { if (c.filter) r.dropped.push('Filter (the synth section only)'); if (c.lfo?.length) r.dropped.push('LFOs'); }
  if (num(c.voice?.octave)) set(`${part}OctA`, 7 + Math.max(-7, Math.min(6, Math.round(c.voice.octave))), 'Octave');
  if (num(c.amp?.level)) set(`${part}LevelA`, fromUnit(c.amp.level), 'Level');
  const me = PARTS.indexOf(part);
  for (const id of ['fx1OnA', 'fx2OnA', 'delOnA', 'ampOnA', 'rotOn', 'verbOn']) set(id, 0);
  for (const [k, e] of Object.entries(c.effects || {})) {
    if (!e || (e.level ?? 0) <= 0) continue;
    const t = String(e.type || k).toLowerCase(), lvl = fromUnit(e.level), what = `Effect ${t}`;
    const two = /phas/.test(t) ? 0 : /flang/.test(t) ? 2 : /vibe|univ/.test(t) ? 3 : /chor|ensemble/.test(t) ? 4 : -1;
    const one = /ring/.test(t) ? 2 : /trem/.test(t) ? 1 : /pan/.test(t) ? 0 : /auto-?\s*wah|touch/.test(t) ? 4 : /wah/.test(t) ? 3 : -1;
    const fx = (n, type) => { set(`fx${n}TypeA`, type); set(`fx${n}SrcA`, me); set(`fx${n}AmtA`, lvl); if (num(e.rate)) set(`fx${n}RateA`, fromUnit(e.rate)); set(`fx${n}ClkA`, 0); set(`fx${n}OnA`, 1, what); };
    if (/delay|echo|ping/.test(t) || k === 'delay') { set('delOnA', 1, what); set('delSrcA', me); set('delClkA', 0); set('delAmtA', lvl); if (num(e.feedback)) set('delFbA', fromUnit(e.feedback)); if (num(e.time)) set('delRateA', fromUnit(1 - e.time)); set('pongA', /ping/.test(t) ? 1 : 0); }
    else if (/rev|hall|room|plate/.test(t) || k === 'reverb') { set('verbOn', 1, what); set('wet', lvl); set('verb', /hall|plate/.test(t) ? 4 : 0); }
    else if (/rotary|leslie/.test(t)) { set('rotOn', 1, what); set('rotSrc', me); }
    else if (two >= 0) fx(2, two); else if (one >= 0) fx(1, one);
    else if (/dist|drive|fuzz|amp/.test(t)) { set('ampOnA', 1, what); set('ampSrcA', me); set('driveA', lvl); } else r.dropped.push(`Effect ${e.type || k}`);
  }
  return { data: D.withName(d, c.name || 'Untitled'), report: tidy(r), choices: [] };
}
