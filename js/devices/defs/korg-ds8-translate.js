// DS-8 and 707 programs and combinations to and from the common sound format. Each oscillator is two FM operators: Timbre is how far the
// modulator is up, so it stands for a filter's cutoff, and the Timbre EG for the filter envelope. A sound of the same kind of unit is exact.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy as tidyReport, adsr, hashBytes, clamp, effectKind } from './translate-helpers.js';

const LFOS = ['triangle', 'saw', 'square', 'sample-hold'], FX_KIND = ['Delay', 'Delay', 'Delay', 'Chorus', 'Flanger', 'Chorus'];
const num = (v) => Number.isFinite(v), harmonic = (p) => p || 0.5, semis = (r) => 12 * Math.log2(r);
/** The modulator's harmonic, as the unit sets its FM chip for a pitch, type and spectrum (0 is half of 1). */
const modOf = (p, type, s) => { const even = p === 0 || p % 2 === 0; return 2 * s + ((type & 1) === (even ? 1 : 0) ? 1 : 0); };
const waveOf = (p, type, s) => { const r = harmonic(modOf(p, type, s)) / harmonic(p); return Number.isInteger(r) && r % 2 === 0 ? 'square' : 'saw'; };
/** Type and spectrum that put the modulator on the carrier's harmonic (all harmonics) or its double (the odd ones). */
function shapeFor(p, square) {
  const m = square ? (p === 0 ? 1 : 2 * p) : p, even = p % 2 === 0, type = (m % 2 === 1) === even ? 1 : 0;
  return { type, spectrum: Math.min(7, m >> 1), exact: m <= 15 };
}
const nearestPitch = (s) => { let best = 0; for (let p = 0; p <= 15; p++) if (Math.abs(semis(harmonic(p)) - s) < Math.abs(semis(harmonic(best)) - s) - 1e-9) best = p; return best; };
const DARK = { sine: 0, triangle: 0.35 };

/** P: the model's settings; P.FAMILY names its format, P.BENDS the bend ranges it has, sister: the other model { family, name, lost, from(bytes) }. */
export function translators(id, name, P, sister) {
  const { FAMILY, AT } = P, HAS_FX = P.BY_KEY.has('fxMode'), bend = (v) => (P.BENDS ? P.BENDS[v] : v);
  function toCommon(d) {
    const { get } = paramIO(P.PARAMS), v = (k) => get(d, k), u = (k, m) => v(k) / m;
    const xmod = v('type2') === 2, main = v('level2') > v('level1') && !xmod ? 2 : 1, mode = HAS_FX ? v('fxMode') : 0, fxLevel = HAS_FX ? u('fxLevel', 15) : 0;
    const osc = [1, 2].map((n) => {
      const p = v(`pitch${n}`), s = semis(harmonic(p)), coarse = Math.round(s), dark = v(`timbre${n}`) === 0 && v(`t${n}Int`) === 0;
      return { wave: dark ? 'sine' : waveOf(p, v(`type${n}`) & 1, v(`spectrum${n}`) - 1), coarse, fine: Math.round((s - coarse) * 100) + (n === 2 ? 4 * v('detune') : 0), level: u(`level${n}`, 63) };
    });
    const eg = (e) => adsr(u(`${e}A`, 31), u(`${e}D`, 31), u(`${e}S`, 15), u(`${e}R`, 15)), slide = v('pStart') && !v('pAL'), amount = v('mgTA') / 63;
    const fx = fxLevel && { type: FX_KIND[mode], level: fxLevel, ...(mode < 3 ? { time: v('fxTime') / 127, feedback: Math.abs(v('fxFeedback')) / 15 } : {}) };
    return {
      model: COMMON_MODEL, kind: 'patch', name: P.nameOf(d),
      voice: { mode: v('assign') ? 'unison' : 'poly', portamento: { on: v('portaTime') > 0, time: u('portaTime', 63) }, bendUp: bend(v('bendPitch')), bendDown: bend(v('bendPitch')), ...(P.BY_KEY.has('octave') ? { octave: v('octave') - 1 } : {}) },
      osc, ...(xmod ? { mix: { crossMod: 0.5 } } : {}),
      pitch: { lfo1: u('mgPitch', 63), envDepth: (slide ? v('pStart') : v('pAL')) / 63, env: slide ? { attack: 0, decay: u('pA', 63) } : { attack: u('pA', 63), decay: u('pD', 63) } },
      filter: { type: 'lpf', slope: 12, cutoff: u(`timbre${main}`, 99), resonance: 0, keyTrack: u(`t${main}Track`, 3), envDepth: u(`t${main}Int`, 15), lfo1: v('mgTimbre') ? amount : 0, env: eg(`t${main}`) },
      amp: { env: eg(`a${main}`), lfo1: v('mgAmp') ? amount : 0 },
      lfo: [{ wave: LFOS[v('mgWave')], rate: u('mgRate', 63), fade: u('mgDelay', 31) }],
      ...(fxLevel ? { effects: { [mode < 3 ? 'delay' : 'modulation']: fx } } : {}),
      velocity: { on: !!(v(`a${main}Vel`) || v(`t${main}Vel`)), depths: { 'amp level': u(`a${main}Vel`, 7), 'filter envelope': u(`t${main}Vel`, 7) } },
      extra: { family: FAMILY, model: id, program: toBase64(d), match: hashBytes(P.withName(d, '')) },
    };
  }

  function fromCommon(c, base) {
    const d = Uint8Array.from(base), r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
    if (mine?.length === P.SIZE) { r.mapped.push('the whole program (the same kind of instrument)'); return { data: P.withName(P.tidy(mine), c.name ?? P.nameOf(mine)), report: r }; }
    const other = c.extra?.family && c.extra.family === sister?.family && c.extra.program ? fromBase64(c.extra.program) : null;
    if (other?.length === P.SIZE) { r.mapped.push(`the whole program (the ${sister.name} has the same voice)`); for (const t of sister.lost) r.dropped.push(t); return { data: P.withName(sister.from(other), c.name ?? P.nameOf(other)), report: r }; }
    const { set } = paramIO(P.PARAMS, r), u = (k, v, m, what) => { if (num(v)) set(d, k, clamp(m * v, 0, m), what); };
    const oscs = (c.osc || []).filter((o) => o?.wave && o.level !== 0), [one, two, ...more] = oscs.filter((o) => o.wave !== 'noise'), f = c.filter || {}, v = c.voice || {};
    if (oscs.some((o) => o.wave === 'noise')) r.dropped.push('noise');
    const octave = P.BY_KEY.has('octave') ? clamp(v.octave || 0, -1, 1) : 0; if (P.BY_KEY.has('octave')) set(d, 'octave', octave + 1);
    const pitchOf = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * ((v.octave || 0) - octave) + (Number(o.fine) || 0) / 100;
    const place = (n, o) => {
      const want = pitchOf(o), p = nearestPitch(want), off = want - semis(harmonic(p)), square = /square|pulse|triangle/.test(o.wave), s = shapeFor(p, square), dark = DARK[o.wave] ?? 1;
      set(d, `pitch${n}`, p, 'oscillator pitch'); set(d, `type${n}`, s.type, 'oscillator waveforms'); set(d, `spectrum${n}`, s.spectrum + 1);
      if (Math.abs(off) > 0.3) r.approximated.push(`OSC ${n} pitch: the nearest harmonic`);
      if (!/^(saw|sine|square)$/.test(o.wave) || !s.exact) r.approximated.push(`waveform ${o.wave.replace(/^rom:/, '')} as FM`);
      u(`level${n}`, o.level ?? 1, 63, 'oscillator levels');
      u(`timbre${n}`, dark * (f.cutoff ?? 0.6), 99, num(f.cutoff) && 'filter cutoff as Timbre');
      u(`t${n}Int`, dark * Math.max(0, f.envDepth || 0), 15, f.envDepth > 0 && 'filter envelope depth');
      if (num(f.keyTrack)) u(`t${n}Track`, Math.max(0, Math.min(1, f.keyTrack)), 3, 'filter key follow');
      if (o.sync) r.dropped.push('oscillator sync'); if (o.pwmDepth) r.dropped.push('pulse width modulation');
      return off;
    };
    const eg = (e, x, what) => { if (!x) return; u(`${e}A`, x.attack, 31, what); u(`${e}D`, x.decay, 31); u(`${e}S`, x.sustain, 15); u(`${e}R`, x.release, 15); };
    if (one) {
      const a = place(1, one);
      if (two) { const cents = 100 * (place(2, two) - a); set(d, 'detune', Math.abs(cents) < 30 ? clamp(Math.abs(cents) / 4, 0, 3) : 0, 'detune'); } else set(d, 'level2', 0);
    }
    if (more.length) r.dropped.push(`${more.length} more oscillator${more.length > 1 ? 's' : ''}`);
    if (num(c.mix?.balance) && one && two && one.level == null && two.level == null) { u('level1', Math.min(1, 1 - c.mix.balance), 63); u('level2', Math.min(1, 1 + c.mix.balance), 63); }
    if (c.mix?.crossMod && two) { set(d, 'type2', 2, 'cross modulation'); r.approximated.push('cross modulation as XMOD'); }
    if (c.mix?.ring) { set(d, 'ring1', 2); r.approximated.push('ring modulation as Ring'); }
    for (const n of [1, 2]) { eg(`t${n}`, f.env, 'filter envelope'); eg(`a${n}`, c.amp?.env, 'amplifier envelope'); }
    if (f.envDepth < 0) r.dropped.push('the inverted filter envelope');
    if (f.resonance > 0.05) r.dropped.push('resonance (the unit has no filter)');
    if (f.type && f.type !== 'lpf') r.dropped.push(`filter type ${f.type}`);
    // voice
    if (v.mode) { set(d, 'assign', v.mode === 'poly' ? 0 : 1, 'assign mode'); if (v.mode === 'legato') set(d, 'trigger', 1); if (v.mode === 'mono' || v.mode === 'legato') r.approximated.push(`${v.mode} as Unison`); }
    u('portaTime', v.portamento?.on ? Math.max(1 / 63, v.portamento.time ?? 0) : 0, 63, v.portamento?.on && 'portamento');
    if (num(v.bendUp)) set(d, 'bendPitch', P.BENDS ? P.BENDS.reduce((best, x, i) => (Math.abs(x - v.bendUp) < Math.abs(P.BENDS[best] - v.bendUp) ? i : best), 0) : clamp(v.bendUp, 0, 12), 'bend range');
    // pitch envelope: a slide into the note, or up and back
    const p = c.pitch || {}, depth = clamp(63 * (p.envDepth || 0), -63, 63), quick = (p.env?.attack ?? 0) < 0.02;
    set(d, 'pStart', quick ? depth : 0); set(d, 'pAL', quick ? 0 : depth, depth && 'pitch envelope'); set(d, 'pRL', 0);
    if (depth) { u('pA', quick ? p.env?.decay ?? 0.3 : p.env.attack, 63); u('pD', quick ? 0 : p.env?.decay ?? 0.3, 63); }
    // the one LFO
    const sum = (k) => Math.abs(p[k] || 0) + Math.abs(f[k] || 0) + Math.abs(c.amp?.[k] || 0), from = sum('lfo2') > sum('lfo1') ? 1 : 0, k = `lfo${from + 1}`, l = c.lfo?.[from] || c.lfo?.[0], tim = Math.abs(f[k] || 0), amp = Math.abs(c.amp?.[k] || 0);
    u('mgPitch', Math.abs(p[k] || 0), 63, 'pitch LFO depth'); u('mgTA', Math.max(tim, amp), 63, (tim || amp) && 'timbre and level LFO depth');
    set(d, 'mgTimbre', tim ? 3 : 0); set(d, 'mgAmp', amp ? 3 : 0);
    if (tim && amp && Math.abs(tim - amp) > 0.05) r.approximated.push('one LFO depth for timbre and level');
    if (sum(from ? 'lfo1' : 'lfo2') > 0) r.dropped.push('the second LFO (the unit has one)');
    if (l) {
      const w = LFOS.indexOf({ sine: 'triangle', 'saw-down': 'saw' }[l.wave] ?? l.wave);
      if (w >= 0) set(d, 'mgWave', w, 'LFO waveform'); else if (l.wave) r.dropped.push(`LFO waveform ${l.wave}`);
      if (l.wave === 'sine' || l.wave === 'saw-down') r.approximated.push(`LFO: ${l.wave} as ${LFOS[w]}`);
      u('mgRate', l.rate, 63, 'LFO speed'); u('mgDelay', l.fade ?? 0, 31);
    }
    // the one effect
    const list = Object.entries(c.effects || {}).filter(([, e]) => e?.level > 0).map(([key, e]) => ({ key, e, kind: effectKind(e.type || key) })).filter((x) => ['delay', 'chorus', 'flanger'].includes(x.kind)), use = HAS_FX && list.sort((a, b) => b.e.level - a.e.level)[0];
    if (HAS_FX) { set(d, 'fxMode', { delay: 0, flanger: 4, chorus: 5 }[use?.kind] ?? 0); u('fxLevel', use?.e.level ?? 0, 15, use && `the effect: ${use.kind}`); }
    if (use && use.kind === 'delay') { u('fxTime', use.e.time ?? 0.8, 127); set(d, 'fxFeedback', clamp(15 * (use.e.feedback ?? 0.3), 0, 15)); set(d, 'fxDepth', 0); }
    for (const [key, e] of Object.entries(c.effects || {})) if (e?.level > 0 && e !== (use || null)?.e) r.dropped.push(e.type ? `${key}: ${e.type}` : key);
    if (c.velocity) {
      const vel = c.velocity.on === false ? {} : c.velocity.depths || {}, of = (x) => Math.abs(Number(vel[x]) || 0);
      for (const n of [1, 2]) { u(`a${n}Vel`, of('amp level'), 7, 'velocity'); u(`t${n}Vel`, of('filter envelope'), 7); }
      if (Object.entries(vel).some(([n, x]) => x && !['amp level', 'filter envelope'].includes(n))) r.dropped.push('velocity on other settings');
    }
    return { data: P.tidy(P.withName(d, c.name ?? '')), report: tidyReport(r) };
  }

  // ---------------------------------------------------------------- combination
  const PAN = [-1, 1, 0], MODES = ['single', 'layer', 'split', 'multi'], KEY0 = 24, S = AT.interval + 2; // key split 0 is C1, note 24
  function combiToCommon(d) {
    const k = d[P.KBD] & 3, split = k === 2, n = [1, 2, 2, 8][k];
    const parts = Array.from({ length: n }, (_, i) => ({
      on: k < 3 || d[AT.voices + i] > 0, channel: d[AT.channel + i], bank: d[AT.program + i] & 128 ? 'card' : 'internal', program: d[AT.program + i] & 127, voices: d[AT.voices + i], pan: PAN[d[AT.pan + i]] ?? 0, ...(AT.volume ? { level: d[AT.volume + i] / 63 } : {}),
      ...(split ? { low: i ? KEY0 + d[S + 1] : 0, high: i ? 127 : KEY0 + d[S] } : {}), ...(k === 1 || split ? { transpose: (split ? 12 * (i ? d[S + 3] - 2 : d[S + 2]) : 0) + (i ? d[AT.interval] : 0) } : {}),
    }));
    return { model: COMMON_MODEL, kind: 'performance', name: '', keyMode: MODES[k], ...(split ? { splitPoint: KEY0 + d[S + 1] } : {}), parts, extra: { family: FAMILY, model: id, combination: toBase64(d), match: hashBytes(d) } };
  }
  function combiFromCommon(c, base) {
    const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.combination ? fromBase64(c.extra.combination) : null;
    if (mine?.length === P.COMBI_SIZE) { r.mapped.push('the whole combination (the same kind of instrument)'); return { data: P.tidyCombi(mine), report: r }; }
    const parts = (c?.parts || []).filter((x) => x && x.on !== false), k = { single: 0, layer: 1, dual: 1, split: 2, multi: 3 }[c?.keyMode] ?? (parts.length > 1 ? 3 : 0), n = [1, 2, 2, 8][k], used = parts.slice(0, n);
    const d = P.setKeyboard(Uint8Array.from(base), k, used[0]?.channel ?? 0);
    r.mapped.push('the keyboard mode');
    if (parts.length > n) r.dropped.push(`${parts.length - n} more part${parts.length - n > 1 ? 's' : ''}`);
    used.forEach((x, i) => { if (num(x.level) && AT.volume && i < n) d[AT.volume + i] = clamp(63 * x.level, 0, 63); if (num(x.pan) && k) d[AT.pan + i] = x.pan < -0.34 ? 0 : x.pan > 0.34 ? 1 : 2; if (k === 3 && Number.isInteger(x.channel)) d[AT.channel + i] = x.channel & 15; });
    if (k === 3) { for (let i = 0; i < 8; i++) d[AT.voices + i] = i < used.length ? Math.floor(8 / used.length) + (i < 8 % used.length ? 1 : 0) : 0; r.mapped.push('the channels'); r.approximated.push('the 8 voices shared equally'); }
    if (k === 2) {
      const lower = [...used].sort((a, b) => (a.low ?? 0) - (b.low ?? 0)), at = c.splitPoint ?? lower[1]?.low ?? 60;
      d[S + 1] = clamp(at - KEY0, 0, P.COMBI_KEY.get('split2').max); d[S] = Math.max(0, d[S + 1] - 1); r.mapped.push('the split point');
    }
    if (k === 1 && num(used[1]?.transpose)) d[AT.interval] = clamp(used[1].transpose - (used[0].transpose || 0), 0, 12);
    if (used.some((x) => x.transpose) && k !== 1) r.dropped.push('transposition');
    if (used.length) r.approximated.push('Programs left to choose (another instrument\'s program numbers do not apply)');
    return { data: P.tidyCombi(d), report: tidyReport(r) };
  }
  return { toCommon, fromCommon, combiToCommon, combiFromCommon };
}
