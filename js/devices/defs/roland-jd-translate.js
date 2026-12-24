// Roland JD-800 and JD-990 patch, multi setup (performance) and special setup (rhythm set) <-> the shared synth model
// (core/mainlib/common.js).
//
// A patch has four tones, each a wave with its own pitch, filter (TVF) and amplifier (TVA) envelopes and two LFOs. Every
// tone that is switched on reads as an oscillator (`rom:<wave name>`, or the plain wave it is); the first one's filter,
// amplifier, pitch envelope and LFOs are the voice's. Time 1 = attack, times 2 + 3 = decay, sustain level = sustain, time
// 4 = release. The bytes are kept in `extra` (family: the unit), so the same model gets its own data back exactly. The JD-990 has more than the JD-800: a pan and
// both LFO depths per tone, a depth for the pitch envelope, eight LFO waveforms, tuning per part.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, tidy, nearestName, effectKind, hashBytes, placeFeature, placeFeatureReported, featureChoice } from './translate-helpers.js';

const TONES = ['t0', 't1', 't2', 't3'];
const feats = (ids, labels) => ids.map((id, value) => ({ value, label: labels[value], id }));
export const lfoList = feats;
const JD800_LFO = feats(['triangle', 'saw', 'square', 'sample-hold', 'random'], ['TRI', 'SAW', 'SQU', 'S/H', 'RND']);
const FILTER_FEATS = feats(['hpf', 'bpf', 'lpf'], ['HPF', 'BPF', 'LPF']);
/** The unit's plain synth waves by the shared model's ids. */
const PLAIN = { saw: 'Syn Saw 1', square: 'FAT Square', pulse: 'Syn Pulse1', triangle: 'Triangle', sine: 'Syn Sine', noise: 'WhiteNoise', supersaw: 'FAT Saw' };
const PLAIN_ID = new Map(Object.entries(PLAIN).filter(([id]) => id !== 'supersaw').map(([id, n]) => [n, id]));

/**
 * cfg: {patch, multi, special: the parameters, waves, family, model, unit, keys: [first, last], cutoffKf: [percent...]}
 * and for the JD-990: jd990: true, lfoFeats, wavePrefix (waves without a known name), parts: [section...], rhythmPart, names
 * for the reports: multiName, specialName.
 */
export function jdTranslator({ patch, multi, special, waves: WAVES, family: FAMILY, model: MODEL_ID, unit, keys, cutoffKf: KF, jd990 = false, lfoFeats = JD800_LFO, wavePrefix = 'jd800-wave', parts: PARTS = ['p0', 'p1', 'p2', 'p3', 'p4'], rhythmPart = 'ps', multiName = 'multi setup', specialName = 'special setup' }) {
  const LFO_FEATS = lfoFeats;
  const KEY_PAN = jd990 ? 'TVA pan' : 'Pan'; const KEY_ENV = jd990 ? 'Envelope mode' : 'ENV mode';
  const MID = jd990 ? 50 : 30; // pan in the middle
  const OWN = new RegExp(`^${wavePrefix}:(\\d)-(\\d+)$`);
  const finder = (params) => {
    const map = new Map(params.map((p) => [`${p.section}|${p.label}`, p]));
    return (s, l) => { const p = map.get(`${s}|${l}`); if (!p) throw new Error(`${unit}: no parameter ${s} ${l}`); return p; };
  };
  const PP = finder(patch); const MP = finder(multi); const SP = finder(special);
  const io = (P, d, r) => ({
    g: (s, l) => readParam(d, P(s, l)),
    set: (s, l, v, what) => { if (v === undefined || v === null || Number.isNaN(v)) return; const p = P(s, l); writeParam(d, p, clamp(v, p.min, p.max)); if (what) r.mapped.push(what); },
  });
  const applyAll = (sections, label) => (x, v, init) => { for (const s of sections) { const q = PP(s, label); writeParam(x, q, v === null ? readParam(init, q) : v); } };

  // ------------------------------------------------------------ waves
  const waveOf = (g, s) => {
    const [source, n] = [g(s, 'WG source'), g(s, 'WG waveform')];
    const name = source === 0 ? WAVES[n] : null; // which card the others are on is not in the data
    return name ? PLAIN_ID.get(name) || `rom:${name}` : `${wavePrefix}:${source}-${n}`;
  };
  function setWave(set, s, o, k, r, P, choices = null) {
    const w = String(o.wave || 'saw');
    let t = null;
    const own = OWN.exec(w);
    if (own) t = [Number(own[1]), Number(own[2])];
    const rom = /^rom:(.*)$/.exec(w);
    if (!t && rom) {
      const near = WAVES.includes(rom[1]) ? WAVES.indexOf(rom[1]) : nearestName(rom[1], WAVES);
      if (near >= 0) { t = [0, near]; if (WAVES[near] !== rom[1]) r.approximated.push(`Wave ${rom[1]} → ${WAVES[near]}`); }
    }
    if (!t) {
      const name = PLAIN[w] || PLAIN.saw;
      t = [0, WAVES.indexOf(name)];
      if (PLAIN[w] !== name || w === 'supersaw') {
        r.approximated.push(`OSC ${k} ${w.replace(/^rom:/, '')} → ${name}`);
        choices?.push(featureChoice(`OSC ${k} wave`, 'osc-wave', w, Object.values(PLAIN).map((n) => [WAVES.indexOf(n), n]), t[1], { apply: (x, v, init) => {
          writeParam(x, P(s, 'WG source'), v === null ? readParam(init, P(s, 'WG source')) : 0); writeParam(x, P(s, 'WG waveform'), v === null ? readParam(init, P(s, 'WG waveform')) : v);
        } }));
      }
    }
    set(s, 'WG source', t[0]); set(s, 'WG waveform', t[1], `Tone ${k} wave`);
  }
  const env = (g, s, k) => ({ attack: g(s, `${k}-ENV time 1`) / 100, decay: (g(s, `${k}-ENV time 2`) + g(s, `${k}-ENV time 3`)) / 200, sustain: g(s, `${k}-ENV sustain level`) / 100, release: g(s, `${k}-ENV time 4`) / 100 });
  const envInto = (set, s, k, e) => {
    const sus = (e.sustain ?? 1) * 100;
    set(s, `${k}-ENV time 1`, (e.attack ?? 0) * 100); set(s, `${k}-ENV level 1`, 100);
    set(s, `${k}-ENV time 2`, (e.decay ?? 0) * 100); set(s, `${k}-ENV level 2`, sus);
    set(s, `${k}-ENV time 3`, (e.decay ?? 0) * 100); set(s, `${k}-ENV sustain level`, sus); set(s, `${k}-ENV time 4`, (e.release ?? 0) * 100);
    if (k === 'F') set(s, 'F-ENV level 4', 0);
  };
  const b50 = (v) => (v - 50) / 50;

  // ------------------------------------------------------------ effects: chorus, delay, reverb (block B), phaser and distortion (A)
  function effectsOf(g) {
    const fx = 'effects'; const out = {};
    const wet = g(fx, 'Balance B') / 100;
    if (g(fx, 'Chorus')) out.chorus = { type: 'Chorus', level: wet * g(fx, 'Chorus level') / 100, rate: g(fx, 'Chorus rate') / 99, depth: g(fx, 'Chorus depth') / 100 };
    if (out.chorus) out.modulation = { type: 'Chorus', level: out.chorus.level };
    else if (g(fx, 'Phaser')) out.modulation = { type: 'Phaser', level: g(fx, 'Phaser mix') / 100 };
    if (g(fx, 'Delay')) out.delay = { type: 'panning-lr', time: g(fx, 'Delay left tap') / PP(fx, 'Delay left tap').max, feedback: Math.abs(g(fx, 'Delay feedback') - 49) / 49, level: wet * Math.max(g(fx, 'Delay center level'), g(fx, 'Delay left level'), g(fx, 'Delay right level')) / 100 };
    if (g(fx, 'Reverb')) out.reverb = { type: ['ROOM1', 'ROOM2', 'HALL1', 'HALL2', 'HALL3', 'HALL4', 'GATE', 'REVERSE', 'FLYING1', 'FLYING2'][g(fx, 'Reverb type')], level: wet * g(fx, 'Reverb level') / 100, time: g(fx, 'Reverb time') / 99 };
    return out;
  }
  function effectsInto(set, fx, r) {
    const e = 'effects'; const b = [];
    for (const l of ['Distortion', 'Phaser', 'Spectrum', 'Enhancer', 'Chorus', 'Delay', 'Reverb']) set(e, l, 0);
    const mod = fx.modulation;
    const kind = mod?.level > 0 ? effectKind(mod.type) : null;
    const cho = fx.chorus?.level > 0 ? fx.chorus : kind && kind !== 'phaser' && ['chorus', 'other', 'flanger', 'tremolo', 'rotary'].includes(kind) ? mod : null;
    if (kind === 'phaser' && !(fx.chorus?.level > 0)) { set(e, 'Phaser', 1, 'Phaser'); set(e, 'Phaser mix', mod.level * 100); } else if (kind && !cho) r.dropped.push(`Effect ${mod.type}`);
    if (cho && !fx.chorus && kind !== 'chorus') r.approximated.push(`Effect ${mod.type} → chorus`);
    if (cho) { set(e, 'Chorus', 1, 'Chorus'); b.push(['Chorus level', cho.level]); if (cho.rate !== undefined) set(e, 'Chorus rate', cho.rate * 99); if (cho.depth !== undefined) set(e, 'Chorus depth', cho.depth * 100); }
    if (fx.delay?.level > 0) {
      const dl = fx.delay;
      set(e, 'Delay', 1, 'Delay');
      if (dl.time !== undefined) for (const t of ['center', 'left', 'right']) set(e, `Delay ${t} tap`, dl.time * PP(e, `Delay ${t} tap`).max);
      if (dl.feedback !== undefined) set(e, 'Delay feedback', 49 + dl.feedback * 49);
      set(e, 'Delay center level', 0); b.push(['Delay left level', dl.level], ['Delay right level', dl.level]);
    }
    if (fx.reverb?.level > 0) {
      const rv = fx.reverb; const name = String(rv.type || '').toUpperCase();
      let t = ['ROOM1', 'ROOM2', 'HALL1', 'HALL2', 'HALL3', 'HALL4', 'GATE', 'REVERSE'].indexOf(name);
      if (t < 0) { t = /ROOM/.test(name) ? 0 : /GATE/.test(name) ? 6 : /REVERSE/.test(name) ? 7 : 2; r.approximated.push(`Reverb ${rv.type || 'type'} → ${['ROOM1', '', 'HALL1', '', '', '', 'GATE', 'REVERSE'][t]}`); }
      set(e, 'Reverb', 1, 'Reverb'); set(e, 'Reverb type', t); b.push(['Reverb level', rv.level]);
      if (rv.time !== undefined) set(e, 'Reverb time', rv.time * 99);
    }
    if (b.length) { set(e, 'Balance B', 50); for (const [l, v] of b) set(e, l, v * 200); } // half dry, half effect
  }

  /** The same family's bytes, kept whole. */
  function exact(c, field, d, r, what) {
    if (c.extra?.family !== FAMILY || !c.extra[field]) return null;
    const src = fromBase64(c.extra[field]);
    d.set(src.subarray(0, d.length));
    r.mapped.push(`all ${Math.min(src.length, d.length)} ${what} bytes (same family: ${c.extra.model})`);
    return { data: d, report: r };
  }

  // ------------------------------------------------------------ patch
  function patchToCommon(d) {
    const { g } = io(PP, d);
    const on = TONES.filter((_, i) => g('common', `Tone ${'ABCD'[i]}`));
    const t = on[0] || 't0';
    const osc = on.map((s) => ({ wave: waveOf(g, s), coarse: g(s, 'WG pitch coarse') - 48, fine: g(s, 'WG pitch fine') - 50, level: g(s, 'TVA level') / 100, pan: jd990 && g(s, 'TVA pan') <= 100 ? (g(s, 'TVA pan') - 50) / 50 : 0 }));
    const [a1, a2] = [osc[0]?.level ?? 0, osc[1]?.level ?? 0];
    const lfo = (n) => ({ wave: LFO_FEATS[g(t, `LFO${n} waveform`)].id, rate: g(t, `LFO${n} rate`) / 100, fade: Math.min(100, g(t, `LFO${n} delay`)) / 100 });
    const via = (k, n) => (jd990 ? b50(g(t, `${k} LFO${n} depth`)) : g(t, `${k} LFO select`) === n - 1 ? b50(g(t, `${k} LFO depth`)) : 0);
    const solo = g('common', 'Solo'); const legato = !!g('common', 'Solo legato');
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: {
        mode: solo ? (legato ? 'legato' : 'mono') : 'poly', legato, portamento: { on: !!(solo && g('common', 'Portamento')), time: g('common', 'Portamento time') / 100 },
        bendUp: g('common', 'Bender range up'), bendDown: g('common', 'Bender range down'), octave: jd990 ? g('common', 'Octave') - 1 : 0,
      },
      osc, mix: { balance: osc.length > 1 && (a1 || a2) ? (a2 - a1) / Math.max(a1, a2) : -1 },
      pitch: {
        lfo1: b50(g(t, 'WG LFO1 depth')), lfo2: b50(g(t, 'WG LFO2 depth')), envDepth: b50(g(t, 'P-ENV level 1')) * (jd990 ? (g(t, 'P-ENV depth') - 12) / 12 : 1),
        env: { attack: g(t, 'P-ENV time 1') / 100, decay: g(t, 'P-ENV time 2') / 100 }, target: 'osc1+2',
      },
      filter: {
        type: FILTER_FEATS[g(t, 'TVF mode')].id, cutoff: g(t, 'TVF cutoff freq') / 100, resonance: g(t, 'TVF resonance') / 100, keyTrack: KF[g(t, 'TVF cutoff key follow')] / 100,
        envDepth: b50(g(t, 'TVF ENV depth')), lfo1: via('TVF', 1), lfo2: via('TVF', 2), env: env(g, t, 'F'),
      },
      amp: { level: g('common', 'Level') / 100, lfo1: via('TVA', 1), lfo2: via('TVA', 2), env: env(g, t, 'A'), pan: 'off' },
      lfo: [lfo(1), lfo(2)], effects: effectsOf(g),
      extra: { family: FAMILY, model: MODEL_ID, patch: toBase64(d), match: hashBytes(d.subarray(16)) },
    };
  }

  function patchFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    const same = exact(c, 'patch', d, r, 'patch');
    if (same) return same;
    const { set } = io(PP, d, r);
    const oscs = (c.osc || []).filter((o) => o && o.on !== false);
    if (!oscs.length) oscs.push({ wave: 'saw' });
    if (oscs.length > 4) r.dropped.push(`${oscs.length - 4} oscillator(s) beyond the 4 tones`);
    const used = TONES.slice(0, Math.min(4, oscs.length));
    const a = c.amp || {}; const f = c.filter || {}; const p = c.pitch || {}; const v = c.voice || {};
    const [l1, l2] = c.lfo || [];
    const bal = oscs.length > 1 ? (c.mix?.balance ?? 0) : -1;
    const choices = [];
    const fType = f.type || f.cutoff !== undefined ? placeFeatureReported(r, choices, 'Filter type', 'filter-type', f.type || 'lpf', FILTER_FEATS, 'lpf', { apply: applyAll(used, 'TVF mode') }) : null;
    const lWave = [l1, l2].map((l, j) => (l?.wave ? placeFeatureReported(r, choices, `LFO ${j + 1} wave`, 'lfo-wave', l.wave, LFO_FEATS, 'triangle', { apply: applyAll(used, `LFO${j + 1} waveform`) }) : null));
    if (c.effects) effectsInto(set, c.effects, r);
    TONES.forEach((s, i) => { set('common', `Tone ${'ABCD'[i]}`, used.includes(s) ? 1 : 0); set('common', `Edit tone ${'ABCD'[i]}`, i === 0 ? 1 : 0); });
    /** The filter and the amplifier each follow one LFO: the one with the larger depth. */
    const oneLfo = (s, k, x1 = 0, x2 = 0) => { if (jd990) { set(s, `${k} LFO1 depth`, 50 + x1 * 50); set(s, `${k} LFO2 depth`, 50 + x2 * 50); return 0; } const two = Math.abs(x2) > Math.abs(x1); set(s, `${k} LFO select`, two ? 1 : 0); set(s, `${k} LFO depth`, 50 + (two ? x2 : x1) * 50); return x1 && x2; };
    let lost = false;
    used.forEach((s, k) => {
      const o = oscs[k];
      setWave(set, s, o, k + 1, r, PP, choices);
      if (typeof o.coarse === 'number') { set(s, 'WG pitch coarse', 48 + o.coarse, `Tone ${k + 1} coarse tune`); if (Math.abs(o.coarse) > 48) r.approximated.push(`Tone ${k + 1} coarse → ±48`); } else if (typeof o.coarse === 'string') { set(s, 'WG pitch coarse', o.coarse === 'wide+' ? 72 : 24); r.approximated.push(`OSC ${k + 1} range ${o.coarse} → two octaves`); }
      if (o.fine !== undefined) set(s, 'WG pitch fine', 50 + o.fine, `Tone ${k + 1} fine tune`);
      const bf = k === 0 ? (bal > 0 ? 1 - bal : 1) : k === 1 ? (bal < 0 ? 1 + bal : 1) : 1;
      set(s, 'TVA level', 100 * (o.level ?? 1) * bf, `Tone ${k + 1} level`);
      if (jd990 && typeof o.pan === 'number') set(s, 'TVA pan', 50 + o.pan * 50, `Tone ${k + 1} pan`);
      else if (typeof o.pan === 'number' && Math.abs(o.pan) > 0.05) r.dropped.push('Oscillator pan (tones have none)');
      if (o.sync) r.dropped.push('Oscillator sync');
      if (fType !== null) set(s, 'TVF mode', fType);
      if (f.cutoff !== undefined) set(s, 'TVF cutoff freq', f.cutoff * 100, 'Cutoff');
      if (f.resonance !== undefined) set(s, 'TVF resonance', f.resonance * 100, 'Resonance');
      if (f.keyTrack !== undefined) set(s, 'TVF cutoff key follow', KF.reduce((b, x, i) => (Math.abs(x - f.keyTrack * 100) < Math.abs(KF[b] - f.keyTrack * 100) ? i : b), 0), 'Cutoff key follow');
      if (f.envDepth !== undefined) set(s, 'TVF ENV depth', 50 + f.envDepth * 50, 'Filter envelope depth');
      if (f.env) { envInto(set, s, 'F', f.env); r.mapped.push('Filter envelope'); }
      if (f.lfo1 !== undefined || f.lfo2 !== undefined) lost = oneLfo(s, 'TVF', f.lfo1, f.lfo2) || lost;
      if (a.env) { envInto(set, s, 'A', a.env); r.mapped.push('Amp envelope'); }
      if (a.lfo1 !== undefined || a.lfo2 !== undefined) lost = oneLfo(s, 'TVA', a.lfo1, a.lfo2) || lost;
      const tgt = p.target || 'osc1+2';
      const here = tgt === 'osc1+2' || (tgt === 'osc1' && k === 0) || (tgt === 'osc2' && k === 1) ? 1 : 0;
      if (p.lfo1 !== undefined) set(s, 'WG LFO1 depth', 50 + here * p.lfo1 * 50, 'Pitch LFO 1');
      if (p.lfo2 !== undefined) set(s, 'WG LFO2 depth', 50 + here * p.lfo2 * 50, 'Pitch LFO 2');
      if (p.envDepth) { set(s, 'P-ENV level 0', 50); if (jd990) { set(s, 'P-ENV level 1', 100); set(s, 'P-ENV depth', 12 + here * p.envDepth * 12, 'Pitch envelope'); } else set(s, 'P-ENV level 1', 50 + here * p.envDepth * 50, 'Pitch envelope'); set(s, 'P-ENV time 1', (p.env?.attack ?? 0) * 100); set(s, 'P-ENV time 2', (p.env?.decay ?? 0) * 100); }
      [l1, l2].forEach((l, j) => {
        if (!l) return;
        if (lWave[j] !== null) set(s, `LFO${j + 1} waveform`, lWave[j]);
        if (l.rate !== undefined) set(s, `LFO${j + 1} rate`, l.rate * 100, `LFO ${j + 1} rate`);
        if (l.fade !== undefined) set(s, `LFO${j + 1} delay`, Math.min(1, l.fade) * 100);
      });
    });
    if (lost) r.approximated.push('Filter / amplifier LFO: only the stronger of the two');
    if (p.target === 'xmod') r.approximated.push('Pitch modulation of cross modulation → the tones\' pitch');
    if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring and cross modulation');
    if (v.mode) {
      set('common', 'Solo', v.mode === 'mono' || v.mode === 'legato' ? 1 : 0, 'Solo');
      set('common', 'Solo legato', v.mode === 'legato' || v.legato ? 1 : 0);
      if (v.mode === 'unison') r.approximated.push('Unison → polyphonic');
    }
    if (v.portamento) { set('common', 'Portamento', v.portamento.on ? 1 : 0, 'Portamento'); set('common', 'Portamento time', (v.portamento.time ?? 0) * 100); }
    if (v.bendUp !== undefined) set('common', 'Bender range up', v.bendUp, 'Bender range up');
    if (v.bendDown !== undefined) set('common', 'Bender range down', v.bendDown, 'Bender range down');
    if (v.octave && jd990 && Math.abs(v.octave) === 1) set('common', 'Octave', 1 + v.octave, 'Octave');
    else if (v.octave) for (const s of used) { const q = PP(s, 'WG pitch coarse'); set(s, 'WG pitch coarse', readParam(d, q) + v.octave * 12, 'Octave shift (the tones\' pitch)'); }
    if (a.level !== undefined) set('common', 'Level', a.level * 100, 'Patch level');
    if (a.pan && a.pan !== 'off') r.dropped.push(`Pan mode ${a.pan}`);
    if (c.tone && (c.tone.bass || c.tone.treble)) { set('common', 'EQ low gain', 15 + (c.tone.bass || 0) * 15, 'Bass (EQ low)'); set('common', 'EQ high gain', 15 + (c.tone.treble || 0) * 15, 'Treble (EQ high)'); }
    if (c.velocity?.depths && Object.keys(c.velocity.depths).length) r.dropped.push('Velocity depths');
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    return { data: d, report: tidy(r), choices };
  }

  // ------------------------------------------------------------ multi setup: the patch parts and the special (rhythm) part
  const none = jd990 ? 256 : 128; // patch "not known"
  function multiToCommon(d) {
    const { g } = io(MP, d);
    const channel = (s) => { const c = g(s, 'Rx channel'); return jd990 ? { on: !!g(s, 'Rx switch'), channel: c } : { on: c < 16, channel: c < 16 ? c : 0 }; };
    const tune = (s) => (jd990 ? { transpose: g(s, 'Pitch coarse') - 48, fine: g(s, 'Pitch fine') - 50 } : { transpose: 0 });
    return {
      model: COMMON_MODEL, kind: 'performance', keyMode: 'multi',
      parts: [...PARTS.map((s) => ({ ...channel(s), program: g(s, 'Patch') < none ? { number: g(s, 'Patch') } : undefined, level: g(s, 'Level') / 100, pan: (g(s, 'Pan') - MID) / MID, ...tune(s), low: 0, high: 127, rhythm: false })),
        { ...channel(rhythmPart), level: g(rhythmPart, 'Level') / 100, pan: jd990 ? (g(rhythmPart, 'Pan') - MID) / MID : 0, ...tune(rhythmPart), low: 0, high: 127, rhythm: true }],
      extra: { family: FAMILY, model: MODEL_ID, performance: toBase64(d), match: hashBytes(d) },
    };
  }
  function multiFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    const same = exact(c, 'performance', d, r, multiName);
    if (same) return same;
    const { set } = io(MP, d, r);
    const parts = (c.parts || []).filter(Boolean);
    const layered = ['single', 'dual', 'layer', 'split', 'velocity-switch'].includes(c.keyMode);
    if (layered && new Set(parts.map((p) => p.channel)).size > 1) r.approximated.push(`${c.keyMode} → parts on one channel (part 1's), so they play together`);
    const ch0 = typeof parts[0]?.channel === 'number' ? parts[0].channel : 0;
    const free = [...PARTS];
    let drum = false; let limits = false; let tuned = false;
    parts.forEach((p, i) => {
      const s = p.rhythm && !drum ? rhythmPart : free.shift();
      if (p.rhythm) drum = true;
      if (!s) { r.dropped.push(`Part ${i + 1}`); return; }
      const what = s === rhythmPart ? (jd990 ? 'Rhythm part' : 'Special part') : `Part ${Number(s.slice(1)) + 1}`;
      const ch = layered ? ch0 : p.channel;
      const on = p.on !== false && typeof ch === 'number';
      if (jd990) { set(s, 'Rx switch', on ? 1 : 0); if (on) set(s, 'Rx channel', ch & 15, `${what} channel`); } else set(s, 'Rx channel', on ? ch & 15 : 16, `${what} channel`);
      if (p.level !== undefined) set(s, 'Level', p.level * 100, `${what} level`);
      if (typeof p.pan === 'number' && (jd990 || s !== rhythmPart)) set(s, 'Pan', MID + p.pan * MID);
      if (jd990) { if (p.transpose !== undefined) set(s, 'Pitch coarse', 48 + p.transpose); if (p.fine !== undefined) set(s, 'Pitch fine', 50 + p.fine); } else if (p.transpose || p.fine) tuned = true;
      if ((p.low ?? 0) > 0 || (p.high ?? 127) < 127) limits = true;
    });
    const off = (s) => (jd990 ? set(s, 'Rx switch', 0) : set(s, 'Rx channel', 16));
    for (const s of free) off(s);
    if (!drum) off(rhythmPart);
    if (tuned) r.dropped.push('Part tuning (the parts have none)');
    if (limits || c.keyMode === 'split') r.dropped.push('Key ranges and split (the parts have none)');
    if (parts.length) r.approximated.push(`Part patches left to choose (another model's program numbers do not apply to the ${unit})`);
    if (typeof c.tempo === 'number') r.dropped.push('Tempo');
    if (c.arpeggio?.on) r.dropped.push('Arpeggio');
    if (c.effects && Object.values(c.effects).some((e) => e?.level > 0)) r.dropped.push(jd990 ? 'Effects' : 'Effects (the multi effects are on the System page)');
    return { data: d, report: tidy(r) };
  }

  // ------------------------------------------------------------ special setup: a sound per key
  const [LOW, HIGH] = keys;
  const KEYS = Array.from({ length: HIGH - LOW + 1 }, (_, i) => LOW + i);
  function specialToCommon(d) {
    const { g } = io(SP, d);
    const notes = KEYS.map((k) => {
      const s = `k${k}`;
      return {
        note: k, wave: waveOf(g, s), coarse: g(s, 'WG pitch coarse') - 48, fine: g(s, 'WG pitch fine') - 50, level: g(s, 'TVA level') / 100, pan: g(s, KEY_PAN) <= 2 * MID ? (g(s, KEY_PAN) - MID) / MID : 0,
        muteGroup: g(s, 'Mute group'), sustain: !g(s, KEY_ENV), filter: { type: FILTER_FEATS[g(s, 'TVF mode')].id, cutoff: g(s, 'TVF cutoff freq') / 100, resonance: g(s, 'TVF resonance') / 100 }, env: env(g, s, 'A'),
      };
    });
    return { model: COMMON_MODEL, kind: 'rhythm', notes, extra: { family: FAMILY, model: MODEL_ID, rhythm: toBase64(d), match: hashBytes(d) } };
  }
  function specialFromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    const same = exact(c, 'rhythm', d, r, specialName);
    if (same) return same;
    const { set } = io(SP, d, r);
    for (const k of KEYS) set(`k${k}`, 'TVA level', 0);
    let n = 0;
    for (const nt of (c.notes || []).filter((x) => typeof x?.note === 'number')) {
      if (nt.note < LOW || nt.note > HIGH) { r.dropped.push(`Key ${nt.note} (the ${specialName} has keys ${LOW}-${HIGH})`); continue; }
      const s = `k${nt.note}`;
      setWave(set, s, nt, nt.note, r, SP);
      set(s, 'WG pitch coarse', 48 + (typeof nt.coarse === 'number' ? nt.coarse : 0));
      if (nt.fine !== undefined) set(s, 'WG pitch fine', 50 + nt.fine);
      set(s, 'TVA level', (nt.level ?? 1) * 100);
      if (typeof nt.pan === 'number') set(s, KEY_PAN, MID + nt.pan * MID);
      if (nt.muteGroup !== undefined) { set(s, 'Mute group', nt.muteGroup); if (nt.muteGroup > SP(s, 'Mute group').max) r.approximated.push(`Mute group → ${jd990 ? 'Z (26 groups)' : 'H (8 groups)'}`); }
      if (nt.sustain !== undefined) set(s, KEY_ENV, nt.sustain ? 0 : 1);
      if (nt.filter) {
        set(s, 'TVF mode', placeFeature('filter-type', nt.filter.type || 'lpf', FILTER_FEATS, 'lpf').value);
        if (nt.filter.cutoff !== undefined) set(s, 'TVF cutoff freq', nt.filter.cutoff * 100);
        if (nt.filter.resonance !== undefined) set(s, 'TVF resonance', nt.filter.resonance * 100);
      }
      if (nt.env) envInto(set, s, 'A', nt.env); else if (nt.decay !== undefined) { set(s, 'A-ENV time 3', nt.decay * 100); set(s, 'A-ENV sustain level', 0); }
      n++;
    }
    r.mapped.push(`${n} drum key(s): wave, tuning, level, pan`);
    return { data: d, report: tidy(r) };
  }

  /** Write a 16-character name. */
  const setName = (d, name) => { for (let i = 0; i < 16; i++) d[i] = clamp(String(name ?? '').charCodeAt(i) || 32, 32, 127); };
  return { patchToCommon, patchFromCommon, multiToCommon, multiFromCommon, specialToCommon, specialFromCommon, setName };
}
