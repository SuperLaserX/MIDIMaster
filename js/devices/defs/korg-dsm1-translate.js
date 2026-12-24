// DSM-1 programs and combinations to and from the common sound format. A program plays one multisound (samples in the unit's
// memory): it is named by its bank and number only, so another instrument's waveform keeps the multisound the program had.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy as tidyReport, adsr, hashBytes, clamp } from './translate-helpers.js';
import { PARAMS, SIZE, VALUES, tidy, nameOf, withName, NAME_LEN, msLabel, MS_CODES, COMBI_SIZE, TIMBRES, VOICES, OWN_CHANNELS, COMBI_KEY, tidyCombi, combiName, withCombiName, timbreAt } from './korg-dsm1-params.js';

export const FAMILY = 'korg-dsm1';
const WAVES = ['sine', 'triangle', 'square'], waveId = (code) => `sample:DSM-1 multisound ${msLabel(code)}`;
const num = (x) => Number.isFinite(x);

export function toCommon(d, model = FAMILY) {
  const { get } = paramIO(PARAMS), v = (k) => get(d, k), u = (k, m = 63) => v(k) / m;
  // six stages as four: the way from the peak to the sustain level is the decay
  const eg = (e) => { const b = u(`${e}b`), s = u(`${e}u`); return adsr(u(`${e}a`), b > s + 0.05 ? Math.max(u(`${e}d`), u(`${e}s`)) : u(`${e}d`), s, u(`${e}r`)); };
  const slides = v('abInt') > 0, vel = { 'amp level': u('velLevel'), 'filter cutoff': u('velCutoff') };
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d),
    voice: { mode: 'poly', bendUp: v('bendRange'), bendDown: v('bendRange') },
    osc: [{ wave: waveId(d[0]), coarse: 0, fine: Math.round((v('tune') / 32) * 50), level: 1 }],
    pitch: { lfo1: u('mgInt'), envDepth: slides ? (v('abPolarity') ? 1 : -1) * u('abInt', 127) : 0, env: { attack: 0, decay: u('abTime', 31) } },
    filter: { type: 'lpf', cutoff: u('cutoff', 127), keyTrack: u('track'), envDepth: (v('vcfPolarity') ? 1 : -1) * u('egInt'), lfo2: u('fmgInt'), env: eg('f') },
    amp: { level: u('level'), env: eg('a') },
    lfo: [{ wave: WAVES[v('mgWave')], rate: u('mgFreq', 31), fade: u('mgDelay', 15) }, { wave: WAVES[v('fmgWave')], rate: u('fmgFreq'), fade: u('fmgDelay'), target: 'filter' }],
    velocity: { on: Object.values(vel).some(Boolean), depths: vel },
    extra: { family: FAMILY, model, program: toBase64(d), match: hashBytes(d.subarray(0, VALUES)) },
  };
}

export function fromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (mine?.length === SIZE) { r.mapped.push('the whole program'); return { data: tidy(mine), report: r }; }
  const { set } = paramIO(PARAMS, r);
  const u = (k, x, what, m = 63) => { if (num(x)) set(d, k, clamp(m * x, 0, m), what); };
  const eg = (e, x, what) => { if (!x) return; u(`${e}a`, x.attack, what); u(`${e}d`, x.decay); u(`${e}b`, x.sustain); u(`${e}s`, x.decay); u(`${e}u`, x.sustain); u(`${e}r`, x.release); };
  // one oscillator: its fine tuning goes over; the sample is the unit's own
  const oscs = (c.osc || []).filter((o) => o?.wave && o.level !== 0 && o.wave !== 'noise'), [one, ...more] = oscs;
  if (one) {
    const m = /^sample:DSM-1 multisound B(\d)-MS(\d)$/.exec(one.wave), code = m ? (m[1] - 1) * 16 + (m[2] - 1) : null;
    if (code !== null && MS_CODES.includes(code)) { d[0] = code; r.mapped.push('the multisound by number'); } else r.approximated.push(`waveform ${one.wave.replace(/^(rom|sample):/, '')}: the multisound the program had`);
    const cents = (Number(one.fine) || 0);
    set(d, 'tune', clamp(Math.round((cents / 50) * 32), -32, 32), 'tune');
    if (Number(one.coarse) || c.voice?.octave) r.dropped.push('oscillator pitch (set Transpose in the combination)');
  }
  if (more.length) r.dropped.push(`${more.length} more oscillator${more.length > 1 ? 's' : ''}`);
  if ((c.osc || []).some((o) => o?.wave === 'noise' && o.level)) r.dropped.push('noise');
  const vo = c.voice || {};
  if (vo.mode && vo.mode !== 'poly') r.dropped.push(`${vo.mode} mode (set the voices in the combination)`);
  if (vo.portamento?.on) r.dropped.push('portamento (the unit has none)');
  if (num(vo.bendUp)) set(d, 'bendRange', clamp(vo.bendUp, 0, 12), 'bend range');
  const f = c.filter;
  if (f) {
    u('cutoff', f.cutoff, 'filter cutoff', 127); u('track', num(f.keyTrack) ? Math.max(0, Math.min(1, f.keyTrack)) : undefined, 'filter key follow');
    if (num(f.envDepth)) { u('egInt', Math.abs(f.envDepth), 'filter envelope depth'); set(d, 'vcfPolarity', f.envDepth < 0 ? 0 : 1); }
    eg('f', f.env, 'filter envelope');
    if (f.resonance > 0.05) r.dropped.push('resonance (the unit has none)');
    if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
  }
  if (num(c.amp?.level)) u('level', c.amp.level, 'level');
  eg('a', c.amp?.env, 'amplifier envelope');
  // auto bend: a slide into the pitch
  const p = c.pitch, depth = p?.envDepth || 0;
  u('abInt', Math.abs(depth), depth ? 'pitch envelope as auto bend' : null, 127);
  if (depth) { set(d, 'abPolarity', depth > 0 ? 1 : 0); u('abTime', p.env?.decay ?? 0.3, null, 31); }
  // two modulation generators: one for the pitch, one for the filter
  const pick = (x) => (Math.abs(x?.lfo2 || 0) > Math.abs(x?.lfo1 || 0) ? 1 : 0), pl = pick(p), fl = pick(f), pAmt = Math.abs(p?.[`lfo${pl + 1}`] || 0), fAmt = Math.abs(f?.[`lfo${fl + 1}`] || 0);
  u('mgInt', pAmt, pAmt && 'pitch LFO depth'); u('fmgInt', fAmt, fAmt && 'filter LFO depth');
  const lp = c.lfo?.[pl] || c.lfo?.[0], lf = c.lfo?.[fl] || c.lfo?.[0];
  const wave = (k, l) => { if (!l?.wave) return; const i = WAVES.indexOf(l.wave); if (i >= 0) set(d, k, i); else r.approximated.push(`LFO waveform ${l.wave} as a triangle`); };
  if (lp) { u('mgFreq', lp.rate, 'LFO speed', 31); u('mgDelay', lp.fade ?? 0, null, 15); wave('mgWave', lp); }
  if (lf) { u('fmgFreq', lf.rate, 'LFO speed'); u('fmgDelay', lf.fade ?? 0); wave('fmgWave', lf); }
  if (c.amp?.lfo1 || c.amp?.lfo2) r.dropped.push('tremolo (no LFO on the VCA)');
  for (const [key, e] of Object.entries(c.effects || {})) if (e?.level > 0) r.dropped.push(e.type ? `${key}: ${e.type}` : key);
  if (c.velocity) {
    const vel = c.velocity.on === false ? {} : c.velocity.depths || {}, of = (n) => Math.abs(Number(vel[n]) || 0);
    u('velLevel', of('amp level'), 'velocity'); u('velCutoff', Math.max(of('filter cutoff'), of('filter envelope')), 'velocity');
    if (Object.entries(vel).some(([n, x]) => x && !['amp level', 'filter cutoff', 'filter envelope'].includes(n))) r.dropped.push('velocity on other settings');
  }
  const e = c.name ? withName(d, String(c.name).slice(0, NAME_LEN)) : d;
  if (c.name) { r.mapped.push('name'); if (String(c.name).trim().length > NAME_LEN) r.approximated.push('the name (8 characters)'); }
  return { data: tidy(e), report: tidyReport(r) };
}

// ---------------------------------------------------------------- combination
const KEY_MODES = ['single', 'split', 'layer', 'split', 'layer', 'split', 'multi', 'multi'];
export function combiToCommon(d) {
  const { get } = paramIO([...COMBI_KEY.values()]), own = d[9] >= OWN_CHANNELS;
  const parts = Array.from({ length: TIMBRES }, (_, t) => {
    const v = (k) => get(d, `${k}${t}`);
    return { on: v('voices') > 0, ...(own ? { channel: v('channel') } : {}), bank: 'internal', program: v('program'), voices: v('voices'), level: v('level') / 63, low: v('keyLow'), high: v('keyHigh'), transpose: v('transpose'), tune: Math.round((v('tune') / 32) * 50) };
  });
  return { model: COMMON_MODEL, kind: 'performance', name: combiName(d), keyMode: KEY_MODES[d[9]] ?? 'multi', parts, extra: { family: FAMILY, model: FAMILY, combination: toBase64(d), match: hashBytes(d) } };
}
export function combiFromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === FAMILY && c.extra.combination ? fromBase64(c.extra.combination) : null;
  if (mine?.length === COMBI_SIZE) { r.mapped.push('the whole combination (the same kind of instrument)'); return { data: tidyCombi(mine), report: r }; }
  let d = Uint8Array.from(base);
  const { set } = paramIO([...COMBI_KEY.values()], r), parts = (c?.parts || []).filter((x) => x && x.on !== false), used = parts.slice(0, TIMBRES);
  d[9] = 7; d[8] = 0; r.mapped.push('the type (MANUAL)');
  if (parts.length > TIMBRES) r.dropped.push(`${parts.length - TIMBRES} more part${parts.length - TIMBRES > 1 ? 's' : ''}`);
  for (let t = 0; t < TIMBRES; t++) d[timbreAt(t) + 10] = 0; // the 16 voices, shared equally
  used.forEach((x, t) => {
    set(d, `voices${t}`, Math.floor(VOICES / used.length), 'the parts');
    if (Number.isInteger(x.channel)) set(d, `channel${t}`, x.channel & 15, 'the channels');
    if (num(x.level)) set(d, `level${t}`, clamp(63 * x.level, 0, 63), 'levels');
    if (num(x.low)) set(d, `keyLow${t}`, clamp(x.low, 0, 127), 'key ranges');
    if (num(x.high)) set(d, `keyHigh${t}`, clamp(x.high, 0, 127));
    if (num(x.transpose)) set(d, `transpose${t}`, clamp(x.transpose, -71, 71), 'transposition');
  });
  if (used.length) { r.approximated.push('the 16 voices shared equally'); r.approximated.push('Programs left to choose (another instrument\'s program numbers do not apply)'); }
  if (c?.name) { d = withCombiName(d, String(c.name).slice(0, NAME_LEN)); r.mapped.push('name'); }
  return { data: tidyCombi(d), report: tidyReport(r) };
}
