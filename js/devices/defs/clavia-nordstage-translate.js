// Nord Stage programs and synth sounds <-> the shared synth model (core/mainlib/common.js). A program translates as its
// main section: the synth, the piano or the organ that is on in the selected panel. Between the Stage Classic and the
// Stage EX everything comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, nearestName } from './translate-helpers.js';
import * as D from './clavia-nordstage-data.js';
import { WAVES } from './clavia-nordstage-texts.js';
import { PIANOS, PIANO_KIND } from './clavia-nordstage-params.js';

const FAMILY = 'clavia-nordstage';
const SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36];
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const semi = (v) => (v === 'wide+' ? 24 : v === 'wide-' ? -24 : Number(v) || 0);
const rd = (d, id) => D.read(d, 'S', id);
const ANALOG = [['saw'], ['saw', 2], ['saw', 0, 1], ['pulse'], ['pulse'], ['pulse', 0, 1], ['triangle'], ['triangle', 0, 1], ['sine', 0, 1], ['noise']];

// ---- synth sound
export function soundToCommon(d) {
  const kind = rd(d, '5:9'), n = rd(d, '5:10'), timbre = unit(rd(d, '5:11'));
  let osc, crossMod = 0;
  if (kind === 2) {
    const [wave, twin, sync] = ANALOG[n] || ['saw'];
    const one = { on: true, wave, coarse: 0, fine: 0, level: 1, sync: !!sync, ...(sync ? { control1: timbre } : {}), ...(wave === 'pulse' && !sync ? { pulseWidth: timbre } : {}) };
    osc = twin ? [{ ...one, fine: -Math.round(timbre * 25) }, { ...one, fine: Math.round(timbre * 25) }] : [one];
  } else if (kind === 1) {
    const ratio = /\d+(?::\d+)+/.exec(WAVES[1][n])?.[0].split(':').map(Number) || [1], carrier = ratio[ratio.length - 1];
    osc = ratio.slice().reverse().map((x) => ({ on: true, wave: 'sine', coarse: Math.round(12 * Math.log2(x / carrier)), fine: 0, level: 1 }));
    crossMod = timbre;
  } else osc = [{ on: true, wave: `rom:${WAVES[0][n] ?? WAVES[0][0]}`, coarse: 0, fine: 0, level: 1, control1: timbre }];
  const env = (a, b, mode) => { const t = unit(rd(d, b)), hold = rd(d, mode) === 1; return { attack: unit(rd(d, a)), decay: hold ? 0 : t, sustain: hold ? 1 : 0, release: t }; };
  const uni = rd(d, '5:3'), track = rd(d, '5:19');
  const vel = {};
  if (rd(d, '5:24')) vel.level = 1;
  if (!rd(d, '5:18') && rd(d, '5:17')) vel.cutoff = unit(rd(d, '5:17'));
  const wheel = {};
  for (const [k, id] of [['cutoff', '5:15'], ['pulseWidth', '5:11']]) { const v = morphOf(d, id, 0); if (v) wheel[k] = Math.max(-1, Math.min(1, v / 127)); }
  return {
    model: COMMON_MODEL, kind: 'patch', name: D.nameOf(d),
    voice: { mode: ['poly', 'mono', 'legato'][rd(d, '5:2')] || 'poly', portamento: { on: rd(d, '5:0') > 0, time: unit(rd(d, '5:0')) }, ...(uni ? { unisonDetune: Math.round(uni / 4) } : {}) },
    osc, mix: { crossMod },
    filter: { type: 'lpf', slope: rd(d, '5:20') ? 24 : 12, cutoff: unit(rd(d, '5:15')), resonance: unit(rd(d, '5:16')), keyTrack: track / 3, envDepth: rd(d, '5:18') ? unit(rd(d, '5:17')) : 0, env: env('5:5', '5:6', '5:7') },
    amp: { level: 1, lfo1: 0, lfo2: 0, pan: 'off', env: env('5:21', '5:22', '5:23') },
    tone: { bass: bipolar(rd(d, '5:25')), treble: bipolar(rd(d, '5:26')) },
    velocity: { on: Object.keys(vel).length > 0, depths: vel }, ...(Object.keys(wheel).length ? { controller: { depths: wheel } } : {}),
    extra: { family: FAMILY, model: FAMILY, match: hashBytes(d), sound: toBase64(d) },
  };
}
const morphOf = (d, id, n) => { const f = D.field('S', id).morph[n]; return D.getBits(d, f); };

const exact = (c, key, size, version) => {
  if (c.extra?.family !== FAMILY || !c.extra[key]) return null;
  const d = fromBase64(c.extra[key]);
  return d.length === size && d[0] === version ? d : null;
};
const isRom = (o) => /^(rom|sample):/.test(o?.wave || '');
const bare = (w) => String(w).replace(/^(rom|sample):/, '');

export function soundFromCommon(c, base) {
  const r = emptyReport(), whole = exact(c, 'sound', D.SOUND_SIZE, 3);
  if (whole) { r.mapped.push('the whole sound (the same instrument)'); return { data: whole, report: tidy(r), choices: [] }; }
  const d = Uint8Array.from(base?.length === D.SOUND_SIZE ? base : D.initSound());
  const set = (id, v, what) => { if (!num(v)) return; D.write(d, 'S', id, v); if (what) r.mapped.push(what); };
  const U = (id, v, what) => { if (num(v)) set(id, fromUnit(v), what); };
  const all = (c.osc || []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0), tuned = all.filter((o) => o.wave !== 'noise');
  const o = tuned[0] || all[0], p = tuned[1];
  if (o) {
    const pick = (kind, n, timbre) => { set('5:9', kind); set('5:10', n); U('5:11', timbre ?? 0); };
    const fm = c.mix?.crossMod || 0;
    if (isRom(o)) {
      const name = bare(o.wave), same = WAVES[0].indexOf(name);
      if (same >= 0) { pick(0, same, o.control1); r.mapped.push('Waveform'); } else {
        const n = /organ|drawb/i.test(name) ? 0 : /\be\.?p\b|rhod|tine|wurl/i.test(name) ? 9 : /bell|glock|vibe/i.test(name) ? 13 : /clav/i.test(name) ? 29 : nearestName(name, WAVES[0]);
        pick(0, Math.max(0, n), 0); r.approximated.push(`${name} → ${WAVES[0][Math.max(0, n)]}`);
      }
    } else if (fm > 0 && p && o.wave === 'sine') {
      const ratio = Math.max(1, Math.round(2 ** ((semi(p.coarse) - semi(o.coarse)) / 12))), list = [1, 2, 3, 5, 9], n = list.indexOf(list.reduce((a, x) => (Math.abs(x - ratio) < Math.abs(a - ratio) ? x : a)));
      pick(1, 1 + n, fm); (list[n] === ratio ? r.mapped : r.approximated).push(`FM ${list[n]}:1`);
    } else if (o.wave === 'sine' && !o.sync) { pick(1, 0, fm); r.mapped.push('Sine'); // one operator without feedback
    } else {
      const w = o.wave || 'saw', twin = p && p.wave === w && !semi(p.coarse) && (p.fine || 0) !== (o.fine || 0);
      if (w === 'supersaw' || (w === 'saw' && twin)) { pick(2, 1, twin ? Math.min(1, Math.abs((p.fine || 0) - (o.fine || 0)) / 50) : o.control1 ?? 0.4); r[w === 'saw' ? 'mapped' : 'approximated'].push('Detuned saws'); } else {
        const n = { saw: 0, pulse: 3, square: 3, triangle: 6, 'triangle-mod': 6, noise: 9, feedback: 1, sine: 8 }[w];
        const synced = o.sync && { saw: 2, pulse: 5, square: 5, triangle: 7, sine: 8 }[w];
        pick(2, synced || (n ?? 0), o.sync ? o.control1 ?? 0.3 : w === 'pulse' ? o.pulseWidth ?? 0 : 0);
        (n == null || w === 'triangle-mod' || w === 'feedback' ? r.approximated : r.mapped).push('Waveform');
      }
      if (p && !twin) r.dropped.push('Oscillator 2 (one oscillator per sound)');
    }
    if (all.some((x) => x.wave === 'noise') && tuned.length) r.dropped.push('Noise');
    if (semi(o.coarse) || o.fine) r.dropped.push('Oscillator pitch (a program has an octave shift)');
  }
  const v = c.voice || {};
  if (v.mode) set('5:2', { mono: 1, legato: 2 }[v.mode] ?? 0, 'Play mode');
  if (v.mode === 'unison' || num(v.unisonDetune)) set('5:3', Math.max(1, Math.min(127, Math.round((v.unisonDetune ?? 8) * 4))), 'Unison');
  if (v.portamento) U('5:0', v.portamento.on === false ? 0 : v.portamento.time ?? 0, 'Glide');
  const f = c.filter;
  if (f) {
    if (f.type && f.type !== 'lpf') r.approximated.push(`${f.type} filter → low pass`);
    U('5:15', f.type === 'hpf' ? 1 : f.cutoff, 'Filter frequency'); U('5:16', f.resonance, 'Resonance');
    if (f.slope) set('5:20', f.slope > 18 ? 1 : 0, 'Slope');
    if (num(f.keyTrack)) set('5:19', Math.round(Math.max(0, Math.min(1, f.keyTrack)) * 3), 'Keyboard track');
    if (num(f.envDepth)) { U('5:17', Math.abs(f.envDepth), 'Filter envelope'); set('5:18', f.envDepth ? 1 : 0); if (f.envDepth < 0) r.approximated.push('Inverted filter envelope → upwards'); }
    if (f.lfo1 || f.lfo2) r.dropped.push('Filter LFO');
  }
  const env = (e, a, b, mode, what) => {
    if (!e) return;
    const hold = (e.sustain ?? 1) >= 0.3;
    U(a, e.attack ?? 0, what); U(b, hold ? e.release ?? 0 : Math.max(e.decay ?? 0, e.release ?? 0)); set(mode, hold ? 1 : 0);
    if (e.sustain > 0.02 && e.sustain < 0.98) r.approximated.push(`${what} sustain`);
  };
  env(f?.env, '5:5', '5:6', '5:7', 'Mod envelope'); env(c.amp?.env, '5:21', '5:22', '5:23', 'Amp envelope');
  if (c.velocity) { const x = c.velocity.on === false ? {} : c.velocity.depths || {}; set('5:24', x.level ? 1 : 0, 'Velocity'); if (x.cutoff && !f?.envDepth) { set('5:18', 0); U('5:17', Math.abs(x.cutoff)); } }
  const w = c.controller?.depths?.cutoff;
  if (num(w)) { D.setBits(d, D.field('S', '5:15').morph[0], Math.round(w * 127)); r.mapped.push('Wheel to filter'); }
  if (c.tone) { if (num(c.tone.bass)) set('5:25', fromBipolar(c.tone.bass), 'Bass and treble'); if (num(c.tone.treble)) set('5:26', fromBipolar(c.tone.treble)); }
  if (c.lfo?.length) r.dropped.push('LFOs');
  return { data: D.withName(d, c.name || 'Untitled'), report: tidy(r), choices: [] };
}

// ---- program
const ON = { organ: '9:4', piano: '9:10', synth: '9:16' }, LEVEL = { organ: '9:3', piano: '9:9', synth: '9:15' }, OCT = { organ: '9:2', piano: '9:8', synth: '9:14' };
const PARTS = ['organ', 'piano', 'synth'];
/** The section a program is about: on, in the selected panel (or the other), loudest first. */
function mainOf(d) {
  const first = D.read(d, 'P', '1:2') ? 'B' : 'A', both = D.read(d, 'P', '1:1');
  for (const panel of both ? [first, first === 'A' ? 'B' : 'A'] : [first]) {
    const on = PARTS.filter((p) => D.read(d, panel, ON[p])).sort((a, b) => D.read(d, panel, LEVEL[b]) - D.read(d, panel, LEVEL[a]));
    if (on.length) return { panel, part: on[0] };
  }
  return { panel: first, part: 'organ' };
}
const KIND_CATS = ['el-piano', 'el-piano', 'keyboards', 'ac-piano', 'ac-piano', 'ac-piano'];
export const programCategory = (d) => { const m = mainOf(d); return m.part === 'organ' ? 'organ' : m.part === 'piano' ? KIND_CATS[D.read(d, m.panel, '4:8')] ?? 'ac-piano' : 'other-synth'; };
const FX1 = ['auto-pan', 'tremolo', 'ring', 'wah', 'auto-wah', 'auto-wah'], FX2 = ['phaser', 'phaser', 'flanger', 'flanger', 'chorus', 'chorus'];

export function programToCommon(d) {
  const { panel, part } = mainOf(d), g = (id) => D.read(d, panel, id), P = (id) => D.read(d, 'P', id), me = PARTS.indexOf(part);
  const s = part === 'synth' ? soundToCommon(D.soundOf(d, panel)) : null;
  const organ = () => {
    const model = P('3:0'), at = D.FIRST_BAR[model] + 9 * g('2:0');
    if (model === 2) return [{ on: true, wave: 'rom:F-Type organ', coarse: 0, fine: 0, level: 1 }];
    return (model ? [-12, 7, 0, 12, 19, 24] : SEMIS).map((x, n) => ({ on: g(`2:${at + n}`) > 0, wave: 'sine', coarse: x, fine: 0, level: g(`2:${at + n}`) / 8 }));
  };
  const osc = s ? s.osc : part === 'organ' ? organ() : [{ on: true, wave: `rom:${PIANOS[g('4:8')] ?? PIANOS[0]}`, coarse: 0, fine: 0, level: 1 }];
  const use = (on, src) => g(on) && g(src) === me, fx = {};
  if (use('7:10', '7:7')) fx.modulation = { type: FX2[g('7:6')], rate: unit(g('7:9')), level: unit(g('7:8')) };
  if (use('7:5', '7:2')) fx[fx.modulation ? 'modulation2' : 'modulation'] = { type: FX1[g('7:1')], rate: unit(g('7:4')), level: unit(g('7:3')) };
  if (use('7:16', '7:11')) fx.delay = { type: g('7:15') ? 'ping-pong' : 'delay', time: 1 - unit(g('7:13')), feedback: unit(g('7:14')), level: unit(g('7:12')) };
  if (use('7:23', '7:18')) fx.distortion = { type: 'amp', level: unit(g('7:19')) };
  if (P('8:4') && P('8:0') === me) fx.rotary = { type: 'rotary', level: 1 };
  if (P('8:9')) fx.reverb = { type: P('8:10') > 2 ? 'hall' : 'room', level: unit(P('8:7')) };
  return {
    ...(s || { model: COMMON_MODEL, kind: 'patch', voice: { mode: 'poly' }, amp: { lfo1: 0, lfo2: 0, pan: 'off', env: { attack: 0, decay: 0, sustain: 1, release: 0 } } }),
    name: D.nameOf(d), osc, voice: { ...(s?.voice || { mode: 'poly' }), octave: g(OCT[part]) - 7 },
    amp: { ...(s?.amp || { lfo1: 0, lfo2: 0, pan: 'off', env: { attack: 0, decay: 0, sustain: 1, release: 0 } }), level: unit(g(LEVEL[part])) },
    effects: fx, extra: { family: FAMILY, model: FAMILY, match: hashBytes(d), program: toBase64(d) },
  };
}
const pianoOf = (w) => { const t = bare(w), same = PIANOS.indexOf(t); return same >= 0 ? same : ([[/clav|harpsi/i, 2], [/wur/i, 1], [/(elec|el\.?|e\.)\s*(tric)?\s*gr|cp-?[78]0/i, 5], [/rhod|e\.?\s*p(ia)?no|\bep\b|tine|suitcase/i, 0], [/upright/i, 4], [/piano|pno|grand/i, 3]].find(([re]) => re.test(t)) || [0, -1])[1]; };

export function programFromCommon(c, base) {
  const r = emptyReport(), whole = exact(c, 'program', D.SIZE, 10);
  if (whole) { r.mapped.push('the whole program (the same instrument)'); return { data: whole, report: tidy(r), choices: [] }; }
  let d = Uint8Array.from(base?.length === D.SIZE ? base : D.initProgram()), choices = [];
  D.write(d, 'P', '1:1', 0); D.write(d, 'P', '1:2', 0);
  const set = (id, v, what) => { if (!num(v)) return; D.write(d, 'A', id, v); if (what) r.mapped.push(what); };
  const all = (c.osc || []).filter((o) => o && o.on !== false), rom = all.find(isRom), piano = rom ? pianoOf(rom.wave) : -1;
  const sines = all.length > 2 && all.every((o) => o.wave === 'sine') && !c.mix?.crossMod;
  const part = piano >= 0 ? 'piano' : sines || (rom && /organ|drawb/i.test(rom.wave) && !WAVES[0].includes(bare(rom.wave))) ? 'organ' : 'synth';
  for (const p of PARTS) set(ON[p], p === part ? 1 : 0);
  if (part === 'piano') { set('4:8', piano, 'Piano'); set('4:3', PIANO_KIND[piano]); set('4:5', 0); if (all.length > 1) r.dropped.push(`${all.length - 1} oscillator(s) beyond the piano`); }
  if (part === 'organ') {
    const bars = Array(9).fill(0); let far = !!rom;
    for (const o of rom ? [] : all) { const [gap, n] = SEMIS.map((s, i) => [Math.abs(s - semi(o.coarse)), i]).sort((a, b) => a[0] - b[0])[0]; far ||= gap > 0; bars[n] = Math.max(bars[n], Math.round(8 * Math.min(1, o.level ?? 1))); }
    if (rom) bars.fill(8, 0, 3);
    D.write(d, 'P', '3:0', 0); set('2:0', 0); bars.forEach((v, n) => set(`2:${D.FIRST_BAR[0] + n}`, v)); (far ? r.approximated : r.mapped).push('Drawbars');
  }
  if (part === 'synth') {
    const s = soundFromCommon({ ...c, extra: undefined }, D.soundOf(d, 'A'));
    d = D.withSound(d, 'A', s.data); for (const k of ['mapped', 'approximated', 'dropped']) r[k].push(...s.report[k]); choices = s.choices;
  } else { if (c.filter) r.dropped.push('Filter (the synth section only)'); if (c.lfo?.length) r.dropped.push('LFOs'); }
  if (num(c.voice?.octave)) set(OCT[part], 7 + Math.max(-7, Math.min(6, Math.round(c.voice.octave))), 'Octave');
  if (num(c.amp?.level)) set(LEVEL[part], fromUnit(c.amp.level), 'Level');
  const me = PARTS.indexOf(part);
  for (const id of ['7:5', '7:10', '7:16', '7:23']) set(id, 0);
  D.write(d, 'P', '8:4', 0); D.write(d, 'P', '8:9', 0);
  for (const [k, e] of Object.entries(c.effects || {})) {
    if (!e || (e.level ?? 0) <= 0) continue;
    const t = String(e.type || k).toLowerCase(), lvl = fromUnit(e.level), what = `Effect ${t}`;
    const two = /phas/.test(t) ? 0 : /flang/.test(t) ? 2 : /chor|ensemble/.test(t) ? 4 : -1;
    const one = /ring/.test(t) ? 2 : /trem/.test(t) ? 1 : /pan/.test(t) ? 0 : /auto-?\s*wah|touch/.test(t) ? 4 : /wah/.test(t) ? 3 : -1;
    const fx = (at, type) => { set(`7:${at}`, type); set(`7:${at + 1}`, me); set(`7:${at + 2}`, lvl); if (num(e.rate)) set(`7:${at + 3}`, fromUnit(e.rate)); set(`7:${at + 4}`, 1, what); };
    if (/delay|echo|ping/.test(t) || k === 'delay') { set('7:16', 1, what); set('7:11', me); set('7:12', lvl); if (num(e.feedback)) set('7:14', fromUnit(e.feedback)); if (num(e.time)) { set('7:13', fromUnit(1 - e.time)); set('7:24', 0); } set('7:15', /ping/.test(t) ? 1 : 0); }
    else if (/rev|hall|room|plate/.test(t) || k === 'reverb') { D.write(d, 'P', '8:9', 1); D.write(d, 'P', '8:7', lvl); D.write(d, 'P', '8:10', /hall|plate/.test(t) ? 4 : 0); r.mapped.push(what); }
    else if (/rotary|leslie/.test(t)) { D.write(d, 'P', '8:4', 1); D.write(d, 'P', '8:0', me); r.mapped.push(what); }
    else if (two >= 0) fx(6, two); else if (one >= 0) fx(1, one);
    else if (/dist|drive|fuzz|amp/.test(t)) { set('7:23', 1, what); set('7:18', me); set('7:19', lvl); } else r.dropped.push(`Effect ${e.type || k}`);
  }
  return { data: D.withName(d, c.name || 'Untitled'), report: tidy(r), choices };
}
