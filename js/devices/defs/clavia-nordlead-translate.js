// Nord Lead / Nord Lead 2 / Nord Lead 2X sounds <-> the shared synth model (core/mainlib/common.js).
//
// Two oscillators (noise as a wave of the second), FM and ring modulation, five filter types, filter and amplifier
// ADSRs, a two-stage modulation envelope, two LFOs. The three share their 66 program bytes; the Nord Lead's lists are
// shorter and its modulation envelope counts its destinations differently (convertPatch). Within the family a sound
// comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, placeFeatureReported, hashBytes } from './translate-helpers.js';

const FAMILY = 'clavia-nordlead';
const PATCH = 66;
const num = (v) => typeof v === 'number' && Number.isFinite(v);

const WAVES = ['pulse', 'saw', 'triangle', 'sine'];
const LFO_WAVES = ['sample-hold', 'saw', 'triangle', 'square', 'random'];
const TYPES = [['lpf', 12], ['lpf', 24], ['hpf', 24], ['bpf', 12], ['notch', 12]];
const AMOUNTS = { cutoff: 3, resonance: 4, 'filter envelope': 5, pulseWidth: 6, level: 17, mix: 2 };

/** A program of generation `from` (1: Nord Lead, 2: Nord Lead 2 and 2X) for generation `to`; `report` gets what changed. */
export function convertPatch(src, from, to, report = emptyReport()) {
  const d = Uint8Array.from(src);
  if (from === to) return d;
  if (to === 2) { // the Nord Lead's one keyboard track step, its "off" at 2
    if (d[61] === 2) d[61] = 3;
    if (d[55]) { d[55] = 3; report.approximated.push('Filter keyboard track → Full'); }
    return d;
  }
  if (d[50] === 3) { d[50] = 2; report.approximated.push('Oscillator 1 sine → triangle'); }
  if (d[52] & 2) report.dropped.push('Ring modulation');
  if (d[52] & 16) report.dropped.push('Filter distortion');
  d[52] &= 1;
  if (d[55]) { if (d[55] < 3) report.approximated.push('Filter keyboard track → on'); d[55] = d[55] > 1 ? 1 : 0; }
  if (d[56] > 2) { report.approximated.push(d[56] === 3 ? 'LFO 1 square → triangle' : 'LFO 1 soft random → random'); d[56] = d[56] === 3 ? 2 : 0; }
  if (d[57] === 4) { d[57] = 3; d[22] = 0; d[47] = 0; report.dropped.push('LFO 1 to FM'); }
  if (d[61] === 2) report.dropped.push('Modulation envelope to pulse width');
  if (d[61] >= 2) d[61] = 2;
  if (d[65] >= 7) { if (d[65] === 7) report.dropped.push('LFO 2 to filter'); d[65] = 3; d[24] = 0; d[49] = 0; }
  return d;
}

export function nordTranslator(M, { cleanPatch, initPatch, initPerf, params }) {
  const own = (d, more) => ({ family: FAMILY, model: M.id, generation: M.gen, match: hashBytes(d), ...more });
  const { get } = paramIO(params);

  function patchToCommon(d) {
    const g = (k) => get(d, k);
    const osc2Coarse = d[0] - 60;
    const arp = [0, 1, 2, 5].includes(d[65]);
    const env = (b) => ({ attack: unit(d[b]), decay: unit(d[b + 1]), sustain: unit(d[b + 2]), release: unit(d[b + 3]) });
    const [type, slope] = TYPES[d[53]] || TYPES[1];
    const amt1 = unit(d[22]);
    const amt2 = unit(d[24]);
    const to2 = (x) => (d[65] === x ? amt2 : 0);
    const depths = Object.fromEntries(Object.entries(AMOUNTS).map(([k, b]) => [k, ((d[b + 25] << 24) >> 24) / 127]).filter(([, v]) => v));
    const pw = d[57] === 0 ? amt1 : 0;
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: { mode: ['mono', 'legato', 'poly'][d[58]] ?? 'poly', portamento: { on: d[16] > 0, time: unit(d[16]) }, octave: d[64] - 2, ...(g('unison') ? { unisonDetune: 12 } : {}) },
      osc: [
        { on: d[2] < 127, wave: WAVES[d[50]] ?? 'saw', coarse: 0, fine: 0, level: Math.min(1, 2 * (1 - unit(d[2]))), pulseWidth: unit(d[6]), pwmDepth: pw },
        { on: d[2] > 0, wave: d[51] === 3 ? 'noise' : WAVES[d[51]] ?? 'saw', coarse: osc2Coarse, fine: Math.round((d[1] - 64) * 50 / 64), level: Math.min(1, 2 * unit(d[2])), pulseWidth: unit(d[6]), pwmDepth: pw, sync: !!(d[52] & 1) },
      ],
      mix: { balance: 2 * unit(d[2]) - 1, crossMod: unit(d[7]), ring: d[52] & 2 ? 1 : 0 },
      pitch: { lfo1: d[57] === 2 || d[57] === 3 ? amt1 : 0, lfo2: to2(4), envDepth: d[61] === 0 ? bipolar(d[20]) : 0, env: { attack: unit(d[18]), decay: unit(d[19]) }, target: 'osc2' },
      filter: { type, slope, cutoff: unit(d[3]), resonance: unit(d[4]), keyTrack: M.gen === 2 ? d[55] / 3 : d[55], envDepth: unit(d[5]), lfo1: d[57] === 1 ? amt1 : 0, lfo2: M.gen === 2 ? to2(7) : 0, env: env(8) },
      amp: { level: unit(d[17]), lfo1: 0, lfo2: to2(3), pan: 'off', env: env(12) },
      lfo: [{ wave: LFO_WAVES[d[56]] ?? 'triangle', rate: unit(d[21]) }, { wave: 'triangle', rate: unit(d[23]) }],
      velocity: { on: Object.keys(depths).length > 0, depths },
      ...(arp ? { arp: { on: true, mode: ['down', 'up', 'updown', null, null, 'random'][d[65]] } } : {}),
      extra: own(d, { program: toBase64(d) }),
    };
  }

  /** The exact bytes of a family sound held in `c.extra[key]`, for this model; or null. */
  function exact(c, key, r) {
    if (c.extra?.family !== FAMILY || !c.extra[key]) return null;
    const src = fromBase64(c.extra[key]);
    const out = Uint8Array.from(src);
    const count = Math.floor(src.length / PATCH);
    for (let i = 0; i < Math.min(count, key === 'performance' ? 4 : 8); i++) out.set(cleanPatch(M, convertPatch(src.subarray(i * PATCH, (i + 1) * PATCH), c.extra.generation || 2, M.gen, r)), i * PATCH);
    r.mapped.push(`the whole ${key} (${c.extra.model === M.id ? 'the same instrument' : 'the Nord Leads share it'})`);
    return out;
  }

  function patchFromCommon(c, base) {
    const r = emptyReport();
    const whole = exact(c, 'program', r);
    if (whole) return { data: whole, report: tidy(r) };
    const d = Uint8Array.from(base);
    const io = paramIO(params, r);
    const choices = [];
    const set = (k, v, what) => io.set(d, k, v, what);
    const U = (k, v, what) => { if (num(v)) set(k, fromUnit(v), what); };
    const opts = (k) => params.find((p) => p.key === k).options;
    const semi = (v) => (v === 'wide+' ? 24 : v === 'wide-' ? -24 : v ?? 0);

    // oscillators: two sounding ones; noise is a wave of oscillator 2
    const all = (c.osc || []).filter((o) => o && o.on !== false);
    if (all.length) {
      const tuned = all.filter((o) => o.wave !== 'noise');
      const noise = all.find((o) => o.wave === 'noise');
      const o1 = tuned[0];
      const o2 = tuned[1] || noise;
      const wave = (o, key, ids, what) => {
        const id = o.wave === 'square' ? 'pulse' : o.wave || 'saw';
        const feats = opts(key).map(([value, label]) => ({ value, label, id: ids[value] }));
        set(key, placeFeatureReported(r, choices, what, 'osc-wave', id, feats, id === 'sine' || id === 'triangle-mod' ? 'triangle' : 'saw', { param: key }));
      };
      if (o1) wave(o1, 'osc1Wave', WAVES, 'Oscillator 1 waveform');
      if (o2) {
        wave(o2, 'osc2Wave', ['pulse', 'saw', 'triangle', 'noise'], 'Oscillator 2 waveform');
        const cents = (semi(o2.coarse) - semi(o1?.coarse)) * 100 + (o2.fine || 0) - (o1?.fine || 0);
        const st = Math.max(-60, Math.min(60, Math.round(cents / 100)));
        set('osc2Semi', 60 + st, 'Oscillator 2 semitones');
        set('osc2Fine', 64 + Math.round((cents - st * 100) * 64 / 50), 'Oscillator 2 fine tune');
        set('sync', (o1?.sync || o2.sync) ? 1 : 0, 'Sync');
      }
      if (num(c.mix?.balance) && o1 && tuned[1]) set('mix', Math.round((c.mix.balance + 1) * 63.5), 'Osc mix');
      else {
        const [a, b] = [o1 ? o1.level ?? 1 : 0, o2 ? o2.level ?? 1 : 0];
        set('mix', a + b ? Math.round(127 * b / (a + b)) : 0, 'Osc mix');
      }
      if (all.length > 2 || (noise && tuned[1])) r.dropped.push(`${all.length - 2} oscillator(s) beyond two`);
      const base1 = semi(o1?.coarse);
      const oct = Math.max(-2, Math.min(2, Math.round(base1 / 12)));
      if (base1) { r.approximated.push('Oscillator 1 pitch → octave shift'); set('octave', 2 + oct); } else set('octave', 2 + Math.max(-2, Math.min(2, c.voice?.octave ?? 0)));
      const p = [o1, o2].find((o) => o && (o.wave === 'pulse' || o.wave === 'square'));
      if (p) { U('pw', p.pulseWidth ?? 1, 'Pulse width'); if (o1 && o2 && num(o1.pulseWidth) && num(o2.pulseWidth) && o1.pulseWidth !== o2.pulseWidth) r.approximated.push('Pulse width: one for both oscillators'); }
      U('fm', c.mix?.crossMod ?? 0, c.mix?.crossMod ? 'Cross modulation (FM)' : null);
      if (M.gen === 2) set('ring', c.mix?.ring ? 1 : 0, c.mix?.ring ? 'Ring modulation' : null); else if (c.mix?.ring) r.dropped.push('Ring modulation');
    }

    const v = c.voice || {};
    if (v.mode) { set('playMode', v.mode === 'mono' ? 0 : v.mode === 'legato' ? 1 : 2, 'Play mode'); set('unison', v.mode === 'unison' || v.unisonDetune ? 1 : 0, 'Unison'); }
    if (v.portamento) set('portamento', v.portamento.on === false ? 0 : fromUnit(v.portamento.time), 'Portamento');
    if (v.bendUp && v.bendUp !== 2) r.dropped.push('Pitch bend range (a performance setting)');

    const f = c.filter || {};
    if (f.type) {
      const feats = opts('filterType').map(([value, label]) => ({ value, label, id: TYPES[value][0] }));
      let val = placeFeatureReported(r, choices, 'Filter type', 'filter-type', f.type, feats, 'lpf', { param: 'filterType' });
      if (val === 0 && (f.slope ?? 24) >= 18) val = 1;
      set('filterType', val);
      if (f.slope && TYPES[val][1] !== f.slope) r.approximated.push(`${f.slope} dB slope → ${TYPES[val][1]} dB`);
    }
    U('cutoff', f.cutoff, 'Filter frequency'); U('resonance', f.resonance, 'Resonance');
    if (num(f.envDepth)) { set('filterEnv', fromUnit(Math.max(0, f.envDepth)), 'Filter envelope amount'); if (f.envDepth < 0) r.dropped.push('Negative filter envelope'); }
    if (num(f.keyTrack)) set('filterTrack', M.gen === 2 ? Math.max(0, Math.min(3, Math.round(f.keyTrack * 3))) : f.keyTrack >= 0.5 ? 1 : 0, 'Filter keyboard track');
    const env = (e, pre, what) => { if (e) { U(`${pre}Attack`, e.attack); U(`${pre}Decay`, e.decay); U(`${pre}Sustain`, e.sustain); U(`${pre}Release`, e.release); r.mapped.push(what); } };
    env(f.env, 'f', 'Filter envelope'); env(c.amp?.env, 'a', 'Amplifier envelope'); U('gain', c.amp?.level, 'Gain');

    // the pitch envelope reaches oscillator 2 only
    if (c.pitch) {
      set('mDest', c.pitch.envDepth ? 0 : M.gen === 2 ? 3 : 2);
      if (c.pitch.envDepth) { set('mAmount', fromBipolar(c.pitch.envDepth)); U('mAttack', c.pitch.env?.attack); U('mDecay', c.pitch.env?.decay); if (c.pitch.target === 'osc2') r.mapped.push('Pitch envelope'); else r.approximated.push('Pitch envelope → oscillator 2 only'); }
    }
    // each LFO has one destination: the deepest wins
    const best = (list) => list.filter(([x]) => num(x) && x).sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]));
    const lost = (list, n) => { for (const [, , what] of list.slice(1)) r.dropped.push(`LFO ${n} to ${what} (one destination each)`); };
    const pwm = Math.max(0, ...all.map((o) => Math.abs(o.pwmDepth || 0)));
    const to1 = best([[c.pitch?.lfo1, 3, 'pitch'], [f.lfo1, 1, 'filter'], [pwm, 0, 'pulse width']]);
    const to2 = best([[c.pitch?.lfo2, 4, 'pitch'], ...(M.gen === 2 ? [[f.lfo2, 7, 'filter']] : []), [c.amp?.lfo2, 3, 'level']]);
    if (M.gen === 1 && f.lfo2) r.dropped.push('LFO 2 to filter');
    if (c.amp?.lfo1) r.dropped.push('LFO 1 to level');
    if (c.lfo || to1.length || to2.length) {
      if (to1.length) set('lfo1Dest', to1[0][1]);
      U('lfo1Amount', to1.length ? Math.abs(to1[0][0]) : 0, to1.length ? `LFO 1 to ${to1[0][2]}` : null); lost(to1, 1);
      set('lfo2Dest', to2.length ? to2[0][1] : M.gen === 2 ? 8 : 3);
      U('lfo2Amount', to2.length ? Math.abs(to2[0][0]) : 0, to2.length ? `LFO 2 to ${to2[0][2]}` : null); lost(to2, 2);
    }
    const [x1, x2] = c.lfo || [];
    if (x1) {
      U('lfo1Rate', x1.rate, 'LFO 1 rate');
      if (x1.wave) {
        const feats = opts('lfo1Wave').map(([value, label]) => ({ value, label, id: LFO_WAVES[value] }));
        set('lfo1Wave', placeFeatureReported(r, choices, 'LFO 1 waveform', 'lfo-wave', x1.wave, feats, 'triangle', { param: 'lfo1Wave' }));
      }
      if (x1.fade) r.dropped.push('LFO 1 fade');
    }
    if (x2) { U('lfo2Rate', x2.rate, 'LFO 2 rate'); if (x2.wave && x2.wave !== 'triangle') r.approximated.push(`LFO 2 ${x2.wave} → its fixed triangle`); }
    // velocity: the amount of each knob the shared model names
    for (const p of params) if (p.at >= 25 && p.at < 50) set(p.key, 0);
    if (c.velocity?.depths && c.velocity.on !== false) {
      for (const [k, x] of Object.entries(c.velocity.depths)) {
        const at = AMOUNTS[k];
        const p = at != null && params.find((q) => q.at === at + 25);
        if (p && num(x)) set(p.key, Math.round(x * 127), `Velocity to ${p.label.toLowerCase()}`); else if (x) r.dropped.push(`Velocity to ${k}`);
      }
    }
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    for (const [k, e] of Object.entries(c.effects || {})) if (e && (e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || k} (no effects on the ${M.name})`);
    return { data: cleanPatch(M, d), report: tidy(r), choices };
  }

  // a kit or performance keeps its own bytes in `extra`; elsewhere its first sound stands for it
  function kitToCommon(d) {
    const c = patchToCommon(d.subarray(0, PATCH));
    return { ...c, kind: 'rhythm', extra: own(d, { kit: toBase64(d) }) };
  }
  function kitFromCommon(c, base) {
    const r = emptyReport();
    const whole = exact(c, 'kit', r);
    if (whole) return { data: whole, report: tidy(r) };
    const d = Uint8Array.from(base);
    const res = patchFromCommon(c, d.subarray(0, PATCH));
    d.set(res.data, 0);
    res.report.approximated.push('One sound: it becomes sound 1 of the kit, the others stay');
    return { data: d, report: tidy(res.report) };
  }
  function perfToCommon(d) {
    const on = [0, 1, 2, 3].filter((s) => d[324 + s]);
    const s0 = on[0] ?? 0;
    const c = patchToCommon(d.subarray(s0 * PATCH, (s0 + 1) * PATCH));
    return { ...c, kind: 'performance', parts: [0, 1, 2, 3].map((s) => ({ part: s + 1, name: `Slot ${'ABCD'[s]}`, on: !!d[324 + s], channel: d[264 + s] < 16 ? d[264 + s] : null })), extra: own(d, { performance: toBase64(d) }) };
  }
  function perfFromCommon(c, base) {
    const r = emptyReport();
    const whole = exact(c, 'performance', r);
    if (whole) { const d = initPerf(M); d.set(whole.subarray(0, Math.min(whole.length, M.perf))); if (M.gen === 1) d[314] &= 3; return { data: d, report: tidy(r) }; }
    const d = Uint8Array.from(base);
    const res = patchFromCommon(c, initPatch(M));
    d.set(res.data, 0);
    for (let s = 0; s < 4; s++) d[324 + s] = s ? 0 : 1;
    if (d[328] >= 99) { d[328] = 0; d[332] = 0; }
    res.report.approximated.push('One sound: slot A plays it, the other slots are off');
    return { data: d, report: tidy(res.report) };
  }
  return { patchToCommon, patchFromCommon, kitToCommon, kitFromCommon, perfToCommon, perfFromCommon };
}
