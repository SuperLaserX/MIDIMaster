// Medusa sounds to and from the shared model (core/mainlib/common.js).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { FIELD } from './polyend-medusa-sound.js';
import { SOUND_BYTES } from './polyend-medusa-protocol.js';

const FAMILY = 'polyend-medusa', FULL = 4095;
const WAVE = ['saw', 'pulse', 'triangle', 'sine', 'wavetable'], ENV = ['attack', 'decay', 'sustain', 'release'];
const OSCS = ['a1', 'a2', 'a3', 'd1', 'd2', 'd3'];
const T_PITCH = 1, T_AMP = 2, T_CUTOFF = 3;

export function toCommon(d) {
  const f = (k) => FIELD.get(k).read(d), u = (k) => f(k) / FULL, env = (k) => Object.fromEntries(ENV.map((s) => [s, u(k + s)]));
  const osc = OSCS.filter((k) => f(`${k}level`) > 0).map((k) => {
    const wave = WAVE[f(`${k}wave`)], analog = k[0] === 'a';
    return { wave: wave === 'pulse' && !(analog && f('pw')) ? 'square' : wave, coarse: 12 * (f(`${k}oct`) - 1) + f(`${k}tune`), fine: f(`${k}fine`), level: u(`${k}level`),
      ...(wave === 'pulse' && analog && f('pw') ? { pulseWidth: 0.5 - 0.45 * u('pw') } : {}), ...((k === 'a2' && f('sync2')) || (k === 'a3' && f('sync3')) ? { sync: true } : {}) };
  });
  if (f('noiselevel')) osc.push({ wave: 'noise', level: u('noiselevel') });
  const filterEnv = f('envfon');
  const lfo = [1, 2, 3, 4, 5].map((n) => ({ wave: ['sine', 'square', 'saw', 'triangle', 'saw-down'][Math.round(4 * u(`lfo${n}wave`))], rate: u(`lfo${n}rate`), depth: f(`lfo${n}on`) && f(`lfo${n}target`) ? u(`lfo${n}amount`) : 0,
    ...({ [T_PITCH]: { target: 'pitch' }, [T_AMP]: { target: 'amp' }, [T_CUTOFF]: { target: 'cutoff' } }[f(`lfo${n}target`)] ?? {}) }));
  return {
    model: COMMON_MODEL, kind: 'patch', name: '',
    voice: { mode: f('mode') === 0 ? 'mono' : 'poly', portamento: { on: f('glide') > 0, time: u('glide') } }, osc,
    filter: { type: f('filter') === 2 ? 'hpf' : 'lpf', slope: [12, 24, 6][f('filter')], cutoff: u('cutoff'), resonance: u('resonance'), keyTrack: u('track'), envDepth: filterEnv ? u('envfamount') : 0, env: env('envf') },
    amp: { level: 1, env: env('enva') }, lfo: lfo.filter((x) => x.depth).concat(lfo.filter((x) => !x.depth)).slice(0, 2),
    extra: { family: FAMILY, model: FAMILY, sound: toBase64(d.subarray(0, SOUND_BYTES)), match: hashBytes(d.subarray(0, SOUND_BYTES)) },
  };
}

export function fromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.sound) { d.set(fromBase64(c.extra.sound).subarray(0, SOUND_BYTES)); r.mapped.push('the whole sound (same family)'); return { data: d, report: r }; }
  const put = (k, v, what) => { const f = FIELD.get(k); if (!Number.isFinite(v)) return; f.write(d, Math.max(f.min, Math.min(f.max, Math.round(v)))); if (what) r.mapped.push(what); };
  const all = (c.osc || []).filter((o) => o && o.wave !== 'noise' && o.on !== false);
  // two oscillators or fewer play three voices (P1), one plays six (P2), more need all of them for one voice (M)
  const mono = ['mono', 'unison', 'legato'].includes(c.voice?.mode) || all.length > 2;
  const list = all.slice(0, mono ? 6 : 2);
  put('mode', mono ? 0 : 1, 'play mode');
  if (all.length > 2 && !['mono', 'unison', 'legato'].includes(c.voice?.mode)) r.approximated.push(`${all.length} oscillators -> one voice (M)`);
  if (all.length > 6) r.approximated.push(`${all.length} oscillators -> the first six`);
  const order = mono ? OSCS : ['a1', 'd1'], level = (o) => (o.level ?? 1) * FULL;
  for (const k of OSCS) put(`${k}level`, 0);
  // in P1 the three voices take the analog and the digital oscillators in turn: all three get the same settings
  order.forEach((k, i) => {
    const o = list[i]; if (!o) return;
    let semis = (Number.isFinite(o.coarse) ? o.coarse : Number.isFinite(o.semitone) ? o.semitone : 0), oct = 1;
    while (semis > 12 && oct < 2) { semis -= 12; oct++; } while (semis < -12 && oct > 0) { semis += 12; oct--; }
    if (Math.abs(semis) > 12) { r.approximated.push(`Osc ${i + 1}: ${o.coarse ?? o.semitone} semitones -> the nearest octave`); while (semis > 12) semis -= 12; while (semis < -12) semis += 12; }
    const w = { saw: 0, supersaw: 0, 'saw-down': 0, pulse: 1, square: 1, triangle: 2, sine: 3 }[o.wave];
    if (w === undefined || o.wave === 'supersaw') r.approximated.push(`Osc ${i + 1}: ${o.wave} -> ${w === undefined ? 'saw' : 'one saw'}`);
    for (const n of mono ? [k] : [1, 2, 3].map((x) => k[0] + x)) {
      put(`${n}wave`, w ?? 0); put(`${n}oct`, oct); put(`${n}tune`, semis); put(`${n}fine`, o.fine ?? o.cents ?? 0); put(`${n}level`, level(o));
    }
    if (o.wave === 'pulse' && k[0] === 'a' && Number.isFinite(o.pulseWidth)) put('pw', ((0.5 - Math.min(o.pulseWidth, 1 - o.pulseWidth)) / 0.45) * FULL, 'pulse width');
    r.mapped.push(`Osc ${i + 1}`);
  });
  put('sync2', mono && list[1]?.sync ? 1 : 0); put('sync3', mono && list[2]?.sync ? 1 : 0);
  const noise = (c.osc || []).find((o) => o?.wave === 'noise');
  put('noiselevel', noise ? (noise.level ?? 0.5) * FULL : 0, noise ? 'noise' : null); if (noise) put('noise', FULL / 2);
  const f = c.filter || {};
  put('filter', f.type === 'hpf' ? 2 : (f.slope ?? 24) >= 24 ? 1 : 0, 'filter type');
  if (f.type && !['lpf', 'hpf'].includes(f.type)) r.approximated.push(`filter ${f.type} -> low-pass`);
  put('cutoff', (f.cutoff ?? 1) * FULL, 'cutoff'); put('resonance', (f.resonance ?? 0) * FULL, 'resonance'); if (f.keyTrack != null) put('track', f.keyTrack * FULL, 'key tracking');
  const env = (k, e, what) => { if (e) for (const s of ENV) if (e[s] != null) put(k + s, e[s] * FULL, `${what} ${s}`); };
  env('envf', f.env, 'filter'); env('enva', c.amp?.env, 'amp');
  const depth = f.envDepth ?? 0;
  put('envfon', depth > 0 ? 1 : 0); put('envfamount', Math.max(0, depth) * FULL, depth > 0 ? 'filter envelope depth' : null);
  if (depth < 0) r.approximated.push('negative filter envelope -> none');
  const glide = c.voice?.portamento; if (glide) put('glide', glide.on ? (glide.time ?? 0.5) * FULL : 0, glide.on ? 'glide' : null);
  (Array.isArray(c.lfo) ? c.lfo : [c.lfo]).filter((x) => x?.depth).slice(0, 5).forEach((x, i) => {
    const n = `lfo${i + 1}`;
    put(`${n}on`, 1); put(`${n}amount`, x.depth * FULL, `LFO ${i + 1}`); if (x.rate != null) put(`${n}rate`, x.rate * FULL);
    put(`${n}wave`, ({ sine: 0, square: 1, saw: 2, 'saw-up': 2, triangle: 3, 'saw-down': 4 }[x.wave] ?? 0) * (FULL / 4)); put(`${n}target`, { pitch: T_PITCH, amp: T_AMP, cutoff: T_CUTOFF, filter: T_CUTOFF }[x.target] ?? T_PITCH);
  });
  return { data: d, report: tidy(r) };
}
