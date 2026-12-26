// DK-600 programs to and from the common sound format. Two oscillators with saw, square or both; the second one is at the pitch of the
// first or up to 8 semitones lower, and one or two octaves apart by the footage. One envelope for the filter and the amplifier.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy as tidyReport, adsr, hashBytes, clamp } from './translate-helpers.js';
import { SIZE, get, set as put, tidy, initProgram, BY_KEY } from './siel-dk600-data.js';

const FAMILY = 'siel-dk600', FEET = [0, 1, 3], octave = (v) => 12 * ((v > 1 ? 2 : v) - 1);
// the resistors of the clock of DCO B: 15 V over 27k, 5 V over 17.8k (coarse) and 115k (fine), against 15 V over 18k for DCO A
const LOW = (15 / 27) / (15 / 27 + 5 / 17.8), CENTS = 87 / 255;
export const detuneOf = (coarse, fine) => 12 * Math.log2(LOW + (1 - LOW) * coarse / 255) + ((fine - 128) * CENTS) / 100;
const LOWEST = detuneOf(0, 0), coarseFor = (semis) => clamp(255 * (2 ** (semis / 12) - LOW) / (1 - LOW), 0, 255);

export function toCommon(d) {
  const u = (k) => get(d, k) / 255, osc = [], add = (waves, foot, pw, level, off, pwm) => {
    const coarse = octave(get(d, foot)) + Math.round(off), fine = Math.round((off - Math.round(off)) * 100);
    if (get(d, waves) & 1) osc.push({ wave: 'saw', coarse, fine, level });
    if (get(d, waves) & 2) osc.push({ wave: 'square', coarse, fine, level, pulseWidth: u(pw), ...(pwm ? { pwmDepth: u('depth3') } : {}) });
  };
  add('wavesA', 'footA', 'pwA', 1, 0, get(d, 'pwm') & 1); add('wavesB', 'footB', 'pwB', get(d, 'half') ? 0.5 : 1, detuneOf(get(d, 'coarse'), get(d, 'fine')), get(d, 'pwm') & 2);
  if (get(d, 'noise')) osc.push({ wave: 'noise', level: u('noise') });
  const env = adsr(u('attack'), u('decay'), u('sustain'), u('release')), to = get(d, 'adsr'), dyn = get(d, 'dynamics');
  return {
    model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: 'poly' }, osc,
    pitch: { lfo1: get(d, 'pitch') ? u('depth1') : 0 },
    filter: { type: 'lpf', slope: 24, cutoff: u('cutoff'), resonance: u('resonance'), keyTrack: get(d, 'track'), envDepth: to & 1 ? u('amount') : 0, lfo2: get(d, 'lfoVcf') ? u('depth3') : 0, env },
    amp: { env: to & 2 ? env : adsr(0, 0, 1, 0) },
    lfo: [{ wave: 'sine', rate: u('speed1') }, { wave: get(d, 'waves3') === 2 ? 'square' : 'triangle', rate: u('speed3') }],
    ...(dyn ? { velocity: { on: true, depths: { ...(dyn & 1 ? { level: 1 } : {}), ...(dyn & 2 ? { attack: -1 } : {}) } } } : {}),
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}

export function fromCommon(c, base) {
  const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (mine?.length === SIZE) { r.mapped.push('the whole program'); return { data: tidy(mine), report: r }; }
  const d = base?.length === SIZE ? tidy(base) : initProgram(), num = Number.isFinite;
  const set = (k, v, what) => { if (!num(v)) return; const p = BY_KEY.get(k); put(d, k, p.options ? v : clamp(v, 0, 255)); if (what) r.mapped.push(what); }, u = (k, v, what) => { if (num(v)) set(k, 255 * v, what); };
  // ---- oscillators: a saw and a square at the same pitch are one oscillator here
  const oscs = (c.osc || []).filter((o) => o?.wave && o.on !== false && o.level !== 0), noise = oscs.find((o) => o.wave === 'noise');
  const pitchOf = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0) + (Number(o.fine) || 0) / 100, waveOf = (o) => (/square|pulse/.test(o.wave) ? 2 : 1), voices = [];
  let more = 0;
  for (const o of oscs) {
    if (o.wave === 'noise') continue;
    const at = pitchOf(o), w = waveOf(o), same = voices.find((v) => Math.abs(v.at - at) < 0.02 && !(v.waves & w) && Math.abs(v.level - (o.level ?? 1)) < 0.1);
    if (!/^(saw|square|pulse)$/.test(o.wave)) r.approximated.push(`waveform ${String(o.wave).replace(/^rom:/, '')} as ${w === 2 ? 'square' : 'saw'}`);
    if (o.sync) r.dropped.push('oscillator sync');
    if (same) { same.waves |= w; if (w === 2) { same.pw = o.pulseWidth; same.pwm = o.pwmDepth; } continue; }
    if (voices.length === 2) { more++; continue; }
    voices.push({ at, waves: w, pw: w === 2 ? o.pulseWidth : undefined, pwm: w === 2 ? o.pwmDepth : 0, level: o.level ?? 1 });
  }
  if (more) r.dropped.push(`${more} more oscillator${more > 1 ? 's' : ''}`);
  const off = (v) => Math.abs(v.at - 12 * Math.round(v.at / 12)); if (voices.length === 2 && off(voices[1]) + 0.01 < off(voices[0])) voices.reverse(); // DCO A plays octaves only
  const [a, b] = voices; let pwm = 0;
  if (a) {
    const foot = clamp(a.at / 12, -1, 1), rest = a.at - 12 * foot; set('wavesA', a.waves, 'oscillator waveforms'); set('footA', FEET[foot + 1], 'oscillator pitch'); if (Math.abs(rest) > 0.3) r.approximated.push('the tuning of DCO A (octaves only)');
    if (num(a.pw)) u('pwA', a.pw, 'pulse width'); if (a.pwm) pwm |= 1;
    set('wavesB', b ? b.waves : 0);
    if (b) {
      const want = b.at - (Math.abs(rest) > 0.3 ? 0 : rest), step = clamp(Math.ceil((want - 0.4) / 12), -1, 1), down = want - 12 * step; set('footB', FEET[step + 1]);
      const coarse = Math.abs(down) <= 0.4 ? 255 : coarseFor(down); set('coarse', coarse); set('fine', 128 + 100 * (down - detuneOf(coarse, 128)) / CENTS / 100, 'detune');
      if (down > 0.45 || down < LOWEST) r.approximated.push('the pitch of DCO B (at most 8 semitones below an octave)');
      if (num(b.pw)) u('pwB', b.pw); if (b.pwm) pwm |= 2;
      set('half', b.level < 0.75 * a.level ? 1 : 0, 'oscillator levels'); if (a.level < 0.75 * b.level) r.approximated.push('the oscillator levels (only DCO B can be lower)');
    }
  }
  set('noise', 255 * (noise ? noise.level ?? 1 : 0), noise && 'noise');
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation');
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push(`${c.voice.mode} mode (the unit is polyphonic only)`);
  if (c.voice?.portamento?.on) r.dropped.push('portamento');
  // ---- filter, the one envelope
  const f = c.filter, amp = c.amp?.env, toFilter = !!f && num(f.envDepth) && f.envDepth > 0;
  if (f) {
    u('cutoff', f.cutoff, 'filter cutoff'); u('resonance', f.resonance, 'resonance'); if (num(f.keyTrack)) set('track', f.keyTrack >= 0.5 ? 1 : 0, 'filter key track'); u('amount', Math.max(0, f.envDepth ?? 0), toFilter && 'filter envelope depth');
    if (f.envDepth < 0) r.dropped.push('negative filter envelope'); if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
  }
  const env = amp ?? f?.env, KEYS = ['attack', 'decay', 'sustain', 'release'];
  if (env) { for (const k of KEYS) u(k, env[k], k === 'attack' ? 'amplifier envelope' : null); if (toFilter && amp && f.env && KEYS.some((k) => Math.abs((f.env[k] ?? 0) - (amp[k] ?? 0)) > 0.1)) r.approximated.push('the filter envelope (one envelope for both)'); }
  set('adsr', toFilter ? 3 : 2);
  // ---- LFOs with fixed tasks: I/II to the pitch, III to the pulse width and the filter
  const from = (o) => { const n = Math.abs(o?.lfo2 || 0) > Math.abs(o?.lfo1 || 0) ? 2 : 1; return { depth: Math.abs(o?.[`lfo${n}`] || 0), lfo: c.lfo?.[n - 1] }; }, vib = from(c.pitch), wah = from(f), width = Math.max(0, ...voices.map((v) => v.pwm || 0));
  set('pitch', vib.depth ? 3 : 0, vib.depth && 'LFO to pitch'); u('depth1', vib.depth); u('speed1', vib.lfo?.rate); if (vib.depth && vib.lfo?.wave && vib.lfo.wave !== 'sine' && vib.lfo.wave !== 'triangle') r.approximated.push(`LFO waveform ${vib.lfo.wave} as sine`);
  set('lfoVcf', wah.depth ? 1 : 0, wah.depth && 'LFO to filter'); set('pwm', pwm, pwm && 'pulse width modulation'); u('depth3', Math.max(wah.depth, width)); const third = wah.depth ? wah.lfo : c.lfo?.[1]; u('speed3', third?.rate); set('waves3', third?.wave === 'square' ? 2 : 1);
  if (wah.depth && width) r.approximated.push('one LFO for the filter and the pulse width'); if (c.pitch?.envDepth) r.dropped.push('the pitch envelope'); if (c.amp?.lfo1 || c.amp?.lfo2) r.dropped.push('tremolo'); if ([vib, wah].some((x) => x.depth && x.lfo?.fade)) r.dropped.push('the LFO delay');
  for (const [k, e] of Object.entries(c.effects || {})) if (e?.level > 0) r.dropped.push(e.type ? `${k}: ${e.type}` : k);
  if (c.velocity) { const v = c.velocity.on === false ? {} : c.velocity.depths || {}; set('dynamics', (v.level || v.cutoff ? 1 : 0) | (v.attack ? 2 : 0), 'velocity'); const rest = Object.keys(v).filter((k) => v[k] && !['level', 'cutoff', 'attack'].includes(k)); if (rest.length) r.dropped.push(`velocity to ${rest.join(', ')}`); }
  if (c.name) r.dropped.push('the name (programs have numbers only)');
  return { data: d, report: tidyReport(r) };
}
