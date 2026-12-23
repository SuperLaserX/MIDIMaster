// Oberheim Xpander / Matrix-12 single and multi <-> the shared synth model (core/mainlib/common.js).
//
// A single has two VCOs (triangle, saw and pulse together, VCO 2 also noise), a 15-mode VCF, two VCAs in a row, five
// envelopes, five LFOs, a vibrato shared by the voices and 20 modulations: everything that moves is a modulation. So the
// filter envelope is the envelope routed to VCF FRQ, the amp envelope the one routed to VCA 2 (else VCA 1).
//
// Both units hold the same 196-byte single: `extra` carries it whole (family "oberheim-xpander"). A multi goes whole to the
// same model and through the OS's own conversion (oberheim-xpander.js toMatrix12) to the other.
//
// Assumptions: VCO frequencies are kept as an interval (VCO 2 - VCO 1) in semitones, since the shared model has no absolute
// pitch; Detune +-31 is read as +-50 cents; envelope times and LFO speeds are taken as their share of the 0-63 range.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, clamp, optionFeatures, placeFeatureReported } from './translate-helpers.js';

const FAMILY = 'oberheim-xpander';
const NAMING = 'oberheim-matrix1000'; // the makers' shared wave names (core/mainlib/aliases.js)
const VCO_WAVES = [[1, 'Triangle'], [2, 'Saw'], [4, 'Pulse'], [16, 'Noise']];
const LFO_NAMES = [[0, 'Triangle'], [1, 'Up saw'], [2, 'Down saw'], [3, 'Square'], [4, 'Random'], [5, 'Noise'], [6, 'Sampled']];
// filter modes: [type, slope]; the notch, phase and mixed ones have no counterpart in the shared model
const MODES = [['lpf', 6], ['lpf', 12], ['lpf', 18], ['lpf', 24], ['hpf', 6], ['hpf', 12], ['hpf', 18], ['bpf', 12], ['bpf', 24], ['bpf', 12], ['lpf', 18], ['bpf', 12], ['bpf', 24], ['bpf', 12], ['lpf', 24]];
const ENV = (n) => 11 + n; // sources
const LFO = (n) => 18 + n;
const D = { vco1: 0, pw1: 1, vco2: 3, pw2: 4, vcf: 6, vca1: 8, vca2: 9 };
const TIMES = (n) => ({ delay: `e${n}d0`, attack: `e${n}a1`, decay: `e${n}d2`, sustain: `e${n}s3`, release: `e${n}r4`, amp: `e${n}a5` });

export function xpanderTranslator(params, { modelId, unitName, init }) {
  const { get } = paramIO(params);
  const u = (v, max = 63) => Math.max(0, Math.min(1, v / max));
  function toCommon(d) {
    const rows = Array.from({ length: 20 }, (_, i) => ({ src: get(d, `m${i}src`), amt: get(d, `m${i}amt`), dst: get(d, `m${i}dst`) })).filter((m) => m.src !== 31 && m.dst !== 63 && m.amt);
    const isEnv = (s) => s >= 12 && s <= 16, isLfo = (s) => s >= 19 && s <= 23;
    const route = (test, ...dsts) => dsts.map((t) => rows.find((m) => m.dst === t && test(m.src))).find(Boolean);
    const env = (n) => { const k = TIMES(n); return { attack: u(get(d, k.attack)), decay: u(get(d, k.decay)), sustain: get(d, `e${n}dadr`) ? 0 : u(get(d, k.sustain)), release: u(get(d, k.release)) }; };
    const wave = (n) => {
      if (get(d, `o${n}pul`)) return 'square';
      if (get(d, `o${n}saw`)) return 'saw';
      if (get(d, `o${n}tri`)) return 'triangle';
      return n === 2 && get(d, 'o2noi') ? 'noise' : 'saw';
    };
    const sounds = (n) => ['tri', 'saw', 'pul', ...(n === 2 ? ['noi'] : [])].some((w) => get(d, `o${n}${w}`)) && get(d, `o${n}vol`) > 0;
    const pwm = (dst) => Math.abs(route(isLfo, dst)?.amt ?? 0) / 63;
    const [v1, v2] = [get(d, 'o1vol'), get(d, 'o2vol')];
    const fenv = route(isEnv, D.vcf), aenv = route(isEnv, D.vca2, D.vca1), penv = route(isEnv, D.vco1, D.vco2);
    // the two LFOs of the model: first those that move something heard
    const lfos = [...new Set(rows.filter((m) => isLfo(m.src)).map((m) => m.src))].slice(0, 2);
    for (const s of [LFO(1), LFO(2)]) if (lfos.length < 2 && !lfos.includes(s)) lfos.push(s);
    const by = (s, ...dsts) => (route((x) => x === s, ...dsts)?.amt ?? 0) / 63;
    const pitchTo = (test) => { const [a, b] = [route(test, D.vco1), route(test, D.vco2)]; return a && !b ? 'osc1' : b && !a ? 'osc2' : 'osc1+2'; };
    const [type, slope] = MODES[get(d, 'fmode')] ?? MODES[3];
    const lfo = (s) => ({ wave: optionFeatures('lfo-wave', LFO_NAMES, NAMING)[get(d, `l${s - 18}wave`)]?.id ?? 'sample-hold', rate: u(get(d, `l${s - 18}speed`)) });
    const lag = get(d, 'o1lag') || get(d, 'o2lag');
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: { mode: 'poly', legato: !!get(d, 'lagleg'), portamento: { on: !!lag && get(d, 'lagin') === 0 && get(d, 'lagrate') > 0, time: u(get(d, 'lagrate')) } },
      osc: [
        { on: sounds(1), wave: wave(1), coarse: 0, fine: 0, pulseWidth: u(get(d, 'o1pw')), pwmDepth: pwm(D.pw1) },
        { on: sounds(2), wave: wave(2), coarse: get(d, 'o2freq') - get(d, 'o1freq'), fine: Math.round(((get(d, 'o2det') - get(d, 'o1det')) * 50) / 31), pulseWidth: u(get(d, 'o2pw')), pwmDepth: pwm(D.pw2), sync: !!get(d, 'o2syn') },
      ],
      mix: { balance: v1 + v2 ? (v2 - v1) / Math.max(v1, v2) : 0 },
      pitch: {
        lfo1: by(lfos[0], D.vco1, D.vco2), lfo2: by(lfos[1], D.vco1, D.vco2), envDepth: penv ? penv.amt / 63 : 0,
        ...(penv ? { env: { attack: env(penv.src - 11).attack, decay: env(penv.src - 11).decay } } : {}),
        target: penv ? pitchTo(isEnv) : pitchTo(isLfo),
      },
      filter: {
        type, slope, cutoff: u(get(d, 'ffreq'), 127), resonance: u(get(d, 'fres')), keyTrack: get(d, 'fkbd') ? 1 : 0,
        envDepth: fenv ? fenv.amt / 63 : 0, lfo1: by(lfos[0], D.vcf), lfo2: by(lfos[1], D.vcf), ...(fenv ? { env: env(fenv.src - 11) } : {}),
      },
      amp: { level: u(get(d, 'vca1')), lfo1: by(lfos[0], D.vca2, D.vca1), lfo2: by(lfos[1], D.vca2, D.vca1), env: env(aenv ? aenv.src - 11 : 2), pan: 'off' },
      lfo: lfos.map(lfo),
      extra: { family: FAMILY, model: modelId, patch: toBase64(d), match: toBase64(Uint8Array.from(d.subarray(0, d.length - 8))) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.patch) {
      const d = Uint8Array.from(base);
      d.set(fromBase64(c.extra.patch).subarray(0, d.length));
      r.mapped.push(`the whole single (same family: ${c.extra.model})`);
      return { data: d, report: r };
    }
    // everything is a modulation here: start from the basic single, so nothing left in the base plays along
    const d = init();
    d.set(base.subarray(base.length - 8), d.length - 8);
    const { set } = paramIO(params, r);
    const choices = [];
    const s63 = (x) => Math.round(Math.max(-1, Math.min(1, x ?? 0)) * 63);
    for (let i = 0; i < 20; i++) { set(d, `m${i}src`, 31); set(d, `m${i}amt`, 0); set(d, `m${i}dst`, 63); }
    let row = 0;
    const route = (src, depth, dst, what) => {
      const amt = s63(depth);
      if (!amt) return;
      if (row >= 20) { r.dropped.push(what); return; }
      set(d, `m${row}src`, src); set(d, `m${row}amt`, amt, what); set(d, `m${row}dst`, dst); row++;
    };

    const v = c.voice || {};
    if (v.mode && v.mode !== 'poly') r.dropped.push(`${v.mode} mode (set by a multi's zone on the ${unitName})`);
    if (v.portamento?.on) {
      set(d, 'lagrate', Math.max(1, s63(v.portamento.time)), 'Portamento (lag rate)');
      for (const n of [1, 2]) { set(d, `o${n}kbd`, 0); set(d, `o${n}lag`, 1); }
    }
    if (v.legato || v.mode === 'legato') set(d, 'lagleg', 1, 'Legato portamento');
    if (v.bendUp !== undefined || v.bendDown !== undefined) r.dropped.push('Bend range (not in a single)');
    if (v.octave) r.dropped.push('Octave shift');

    const osc = c.osc || [];
    const freq1 = 12;
    for (const n of [1, 2]) {
      const o = osc[n - 1];
      if (!o && n === 1) continue;
      if (!o || o.on === false) { set(d, `o${n}vol`, 0, `VCO ${n} off`); continue; }
      const off = n === 1 ? 5 : 11;
      const w = String(o.wave || 'saw');
      const list = VCO_WAVES.filter(([x]) => n === 2 || x !== 16);
      const fallback = w === 'noise' ? 'square' : ['sine', 'triangle-mod'].includes(w) ? 'triangle' : 'saw';
      const bits = placeFeatureReported(r, choices, `VCO ${n} wave`, 'osc-wave', w, optionFeatures('osc-wave', list, NAMING), fallback, {
        apply: (x, val, i0) => { x[off] = val === null ? i0[off] : (x[off] & 8) | val; },
      });
      d[off] = bits;
      if (o.pulseWidth !== undefined) set(d, `o${n}pw`, s63(o.pulseWidth), `VCO ${n} pulse width`);
      if (o.fine) { set(d, `o${n}det`, clamp((o.fine * 31) / 50, -31, 31), `VCO ${n} detune`); r.approximated.push('Detune ±50 cents → ±31 steps'); }
    }
    if (osc.length) {
      const semis = (o) => (typeof o?.coarse === 'number' ? o.coarse : o?.coarse === 'wide+' ? 24 : o?.coarse === 'wide-' ? -24 : 0);
      const gap = Math.round(semis(osc[1]) - semis(osc[0]));
      const low = clamp(freq1, Math.max(0, -gap), 63 - Math.max(0, gap));
      set(d, 'o1freq', osc[1] ? low : freq1);
      if (osc[1]) {
        set(d, 'o2freq', low + gap, 'VCO 2 frequency (interval to VCO 1)');
        if (low + gap < 0 || low + gap > 63) r.approximated.push('VCO 2 interval beyond the VCO range: clipped');
        if (osc[1].sync) set(d, 'o2syn', 1, 'Sync');
      }
    }
    const mix = c.mix || {};
    if (mix.balance && osc[0]?.on !== false && osc[1] && osc[1].on !== false) {
      set(d, mix.balance > 0 ? 'o1vol' : 'o2vol', s63(1 - Math.abs(mix.balance)), 'Mix (VCO volumes)');
    }
    if (mix.ring) r.dropped.push('Ring modulator');
    if (mix.crossMod) { set(d, 'fmamp', s63(mix.crossMod), 'Cross modulation (FM)'); r.approximated.push('Cross modulation → FM by VCO 2'); }

    // envelopes: 1 the filter, 2 the amplifier, 3 the pitch
    const envAt = (n, e, what) => {
      if (!e) return;
      const k = TIMES(n);
      set(d, k.attack, s63(e.attack), what); set(d, k.decay, s63(e.decay)); set(d, k.sustain, s63(e.sustain ?? 0)); set(d, k.release, s63(e.release ?? e.decay)); set(d, k.amp, 63);
    };
    const f = c.filter || {};
    if (f.type || f.slope) {
      const type = f.type || 'lpf', slope = f.slope || 24;
      const same = MODES.slice(0, 9).map(([t, s], i) => ({ i, t, s })).filter((m) => m.t === type);
      const near = (same.length ? same : [{ i: 3, s: 24 }]).reduce((a, b) => (Math.abs(b.s - slope) < Math.abs(a.s - slope) ? b : a));
      set(d, 'fmode', near.i, 'Filter mode');
      if (!same.length) r.approximated.push(`Filter ${type} → low pass`);
      else if (near.s !== slope) r.approximated.push(`${slope} dB slope → ${near.s} dB`);
    }
    if (f.cutoff !== undefined) set(d, 'ffreq', Math.round(f.cutoff * 127), 'Filter frequency');
    if (f.resonance !== undefined) set(d, 'fres', s63(f.resonance), 'Resonance');
    if (f.keyTrack !== undefined) { set(d, 'fkbd', f.keyTrack > 0.25 ? 1 : 0, 'Filter key tracking'); if (f.keyTrack > 0.25 && f.keyTrack < 0.9) r.approximated.push('Filter key follow → full keyboard tracking'); }
    set(d, 'flev', 0);
    envAt(1, f.env, 'Filter envelope (Env 1)');
    route(ENV(1), f.envDepth, D.vcf, 'Filter envelope depth (Env 1 → VCF FRQ)');
    const a = c.amp || {};
    if (a.level !== undefined) set(d, 'vca1', s63(a.level), 'Level (VCA 1)');
    envAt(2, a.env, 'Amp envelope (Env 2)');
    route(ENV(2), 1, D.vca2, 'Amp envelope (Env 2 → VCA 2)');
    if (a.pan && a.pan !== 'off') r.dropped.push('Pan (set by a multi)');

    const ph = c.pitch || {};
    const vcos = ph.target === 'osc1' ? [D.vco1] : ph.target === 'osc2' ? [D.vco2] : [D.vco1, D.vco2];
    if (ph.target === 'xmod') r.approximated.push('Pitch modulation of the cross modulation → VCO frequencies');
    if (ph.envDepth) { envAt(3, { ...ph.env, sustain: 0 }, 'Pitch envelope (Env 3)'); for (const x of vcos) route(ENV(3), ph.envDepth, x, 'Pitch envelope depth'); }
    (c.lfo || []).slice(0, 2).forEach((l, i) => {
      const n = i + 1;
      if (l?.wave) set(d, `l${n}wave`, placeFeatureReported(r, choices, `LFO ${n} wave`, 'lfo-wave', l.wave, optionFeatures('lfo-wave', LFO_NAMES, NAMING), 'triangle', { param: `l${n}wave` }));
      if (l?.rate !== undefined) set(d, `l${n}speed`, s63(l.rate), `LFO ${n} speed`);
      if (l?.fade) r.dropped.push(`LFO ${n} fade`);
    });
    for (const n of [1, 2]) {
      for (const x of vcos) route(LFO(n), ph[`lfo${n}`], x, `Pitch LFO ${n} depth`);
      route(LFO(n), f[`lfo${n}`], D.vcf, `Filter LFO ${n} depth`);
      route(LFO(n), a[`lfo${n}`], D.vca2, `Amp LFO ${n} depth`);
    }
    osc.slice(0, 2).forEach((o, i) => { if (o?.pwmDepth) route(LFO(2), o.pwmDepth, i ? D.pw2 : D.pw1, `VCO ${i + 1} pulse width by LFO 2`); });

    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    for (const [k, e] of Object.entries(c.effects || {})) if (e && (e.level ?? 0) > 0) r.dropped.push(`Effect ${e.type || k} (no effects on the ${unitName})`);
    if (Object.keys(c.velocity?.depths || {}).length) r.dropped.push('Velocity depths');
    if (Object.keys(c.controller?.depths || {}).length) r.dropped.push('Controller depths');
    if (osc.length > 2) r.dropped.push(`${osc.length - 2} oscillator(s) beyond VCO 1 and 2`);
    return { data: d, report: tidy(r), choices };
  }
  return { toCommon, fromCommon };
}

/**
 * A multi as a performance: voices with the same patch, input and transpose make one part. A part's channel and key range
 * are its zone's (no channel: OMNI). From another maker, each part gets a zone of its own and an equal share of the voices.
 */
export function multiTranslator({ modelId, unitName, m12, layout: Y, init, toMatrix12, toXpander }) {
  const s8 = (v) => (v << 24) >> 24;
  const zones = Y.zones, firstCh = m12 ? 6 : 9;
  const PAN = [-1, -0.67, -0.33, 0, 0.33, 0.67, 1, 0];
  function toCommon(d) {
    const parts = new Map();
    for (let i = 0; i < Y.voices; i++) {
      const v = Y.voice(i), input = d[v.input], program = d[Y.patches + i], transpose = s8(d[v.transpose]);
      const key = [input, program, transpose].join();
      const voice = { level: d[v.volume] / 63, pan: PAN[d[v.pan] & 7] };
      if (parts.has(key)) { parts.get(key).voices.push(voice); continue; }
      const z = input < zones ? Y.zone(input) : null;
      const ch = z ? d[z.channel] : input >= firstCh && input < firstCh + 16 ? input - firstCh : 16;
      parts.set(key, { program, transpose, low: z ? d[z.low] : 0, high: z ? d[z.high] : 127, on: !z || d[z.low] <= d[z.high], ...(ch < 16 ? { channel: ch } : {}), voices: [voice] });
    }
    const list = [...parts.values()].map(({ voices, ...p }) => ({ ...p, level: Math.max(...voices.map((x) => x.level)), pan: Math.round((voices.reduce((a, x) => a + x.pan, 0) / voices.length) * 100) / 100 }));
    const on = list.filter((p) => p.on && p.level > 0);
    const apart = on.length > 1 && on.some((p) => p.low > 0 || p.high < 127);
    return {
      model: COMMON_MODEL, kind: 'performance',
      keyMode: on.length < 2 ? 'single' : apart ? 'split' : 'layer', splitPoint: apart ? Math.max(...on.map((p) => p.low)) : 60, parts: list,
      extra: { family: FAMILY, model: modelId, multi: toBase64(d), match: toBase64(Uint8Array.from(d.subarray(0, d.length - 8))) },
    };
  }
  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === FAMILY && c.extra.multi) {
      const src = fromBase64(c.extra.multi);
      if (src.length === Y.size) { r.mapped.push(`the whole multi (${c.extra.model})`); return { data: Uint8Array.from(src), report: r }; }
      r.mapped.push(`the ${c.extra.model === 'oberheim-xpander' ? 'Xpander' : 'Matrix-12'} multi`);
      if (m12) { r.approximated.push('Voices 7 to 12 play the same as 1 to 6'); return { data: toMatrix12(src), report: r }; }
      const { data, lost } = toXpander(src);
      r.dropped.push(...lost);
      return { data, report: r };
    }
    const d = init();
    d.set(base.subarray(base.length - 8), d.length - 8);
    const all = (c.parts || []).filter((p) => p && p.on !== false);
    const parts = (c.keyMode === 'single' ? all.slice(0, 1) : all).slice(0, Y.voices);
    if (all.length > Y.voices) r.dropped.push(`${all.length - Y.voices} part(s) beyond the ${Y.voices} voices`);
    const n = Math.max(1, parts.length), split = c.keyMode === 'split' && Number.isInteger(c.splitPoint);
    const ranges = parts.some((p) => Number.isInteger(p.low) || Number.isInteger(p.high));
    parts.forEach((p, k) => {
      const low = p.low ?? (split && !ranges && k === 1 ? c.splitPoint : 0), high = p.high ?? (split && !ranges && k === 0 ? c.splitPoint - 1 : 127);
      const channel = Number.isInteger(p.channel) && p.channel >= 0 && p.channel < 16 ? p.channel : 16;
      let input = k;
      if (k < zones) {
        const z = Y.zone(k);
        d[z.channel] = channel; d[z.low] = clamp(low, 0, 127); d[z.high] = clamp(high, 0, 127);
        if (z.flags) d[z.flags] = 31;
      } else {
        input = channel < 16 ? firstCh + channel : 0;
        if (low > 0 || high < 127 || channel === 16) r.approximated.push(`Part ${k + 1}: ${channel < 16 ? 'its key range is left out' : 'shares zone 1'} (${zones} zones)`);
      }
      for (let i = Math.floor((k * Y.voices) / n); i < Math.floor(((k + 1) * Y.voices) / n); i++) {
        const v = Y.voice(i);
        d[v.input] = input;
        d[v.transpose] = clamp(p.transpose ?? 0, -36, 24) & 0xff;
        if (typeof p.level === 'number') d[v.volume] = clamp(p.level * 63, 0, 63);
        if (typeof p.pan === 'number') d[v.pan] = clamp(3 + p.pan * 3, 0, 6);
      }
      if ((p.transpose ?? 0) < -36 || (p.transpose ?? 0) > 24) r.approximated.push('Transpose limited to -36 to +24');
      if (p.fine) r.dropped.push('Fine tuning');
    });
    if (parts.length) r.mapped.push('Parts: a zone each, with channel, key range, transpose, level and pan');
    if (parts.length > 1) r.approximated.push(`The ${Y.voices} voices are shared out equally`);
    if (c.keyMode === 'velocity-switch') r.dropped.push('Velocity switch (all parts sound)');
    r.approximated.push('Patches left to choose (another instrument\'s program numbers do not name these sounds)');
    if (c.effects) r.dropped.push(`Effects (none on the ${unitName})`);
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
