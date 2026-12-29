// DK-80 programs to and from the common sound format. The unit has two voices of one oscillator each, with their own filter and
// envelopes: they become two oscillators, and the filter and amplifier are those of the first voice that sounds.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy as tidyReport, adsr, hashBytes, clamp, effectKind } from './translate-helpers.js';
import { BY_KEY, SIZE, initProgram, keyName } from './siel-dk80-data.js';

const FAMILY = 'siel-dk80', FEET = [64, 65, 66, 67], TRACK = [0, 0.5, 1], CENT = 3; // a step of the fine tune lowers voice B by about 3 cents (measured in the unit's program, docs/devices/siel-dk80.md)
const near = (list, v) => list.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(list[best] - v) ? i : best), 0);

export function toCommon(d) {
  const g = (k) => BY_KEY.get(k).get(d), heard = (s) => g(`${s}62`) > 0 && g(`${s}82`) > 0 && !(s === 'a' ? g('a61') === 0 : g('b61') === 61);
  const sounding = ['a', 'b'].filter(heard), v = sounding[0] ?? 'a', u = (n, s = v) => g(`${s}${n}`) / 15;
  const env = (at) => { const [a, dec, bp, sl, su, r] = [0, 1, 2, 3, 4, 5].map((i) => u(at + i)); return adsr(a, bp > su + 0.05 && su < bp ? Math.max(dec, sl) : dec, su, r); };
  const osc = sounding.map((s) => {
    const saw = g(`${s}62`) === 2, levels = FEET.map((n) => g(`${s}${n}`)), top = saw ? g(`${s}63`) - 1 : levels.indexOf(Math.max(...levels));
    const keys = s === 'a' ? { high: g('a61') } : { low: g('b61') }, split = s === 'a' ? g('a61') < 61 : g('b61') > 0;
    return { wave: saw ? 'saw' : 'square', coarse: 12 * (top - 1) + (s === 'b' ? g('p21') : 0), fine: s === 'b' ? 0 - g('p22') * CENT : 0, level: g(`${s}82`) / 15, ...(split ? { keys: s === 'a' ? `below ${keyName(36 + keys.high)}` : `from ${keyName(36 + keys.low)}` } : {}) };
  });
  if (g('p23')) osc.push({ wave: 'noise', level: g('p23') / 15 });
  const lfo = (n) => (g(`${v}${n}5`) === 2 ? Math.max(u(n * 10 + 2), u(n * 10 + 3)) : u(n * 10 + 3));
  return {
    model: COMMON_MODEL, kind: 'patch', name: '',
    voice: { mode: 'poly' }, osc,
    pitch: { lfo1: lfo(5) },
    filter: { type: 'lpf', slope: 24, cutoff: g(`${v}71`) / 99, resonance: u(72), keyTrack: TRACK[g(`${v}73`)] ?? 1, envDepth: u(75), lfo2: lfo(4), env: env(31) },
    amp: { env: env(11) },
    lfo: [{ wave: 'triangle', rate: u(51), fade: g(`${v}55`) === 2 ? u(54) : 0 }, { wave: g(`${v}46`) === 2 ? 'square' : 'triangle', rate: u(41), fade: g(`${v}45`) === 2 ? u(44) : 0 }],
    ...(g(`${v}81`) ? { effects: { modulation: { type: 'Chorus', level: 0.5 } } } : {}),
    velocity: { on: !!(g(`${v}17`) || g(`${v}37`)), depths: { 'amp level': g(`${v}17`), 'filter envelope': g(`${v}37`) } },
    extra: { family: FAMILY, model: FAMILY, program: toBase64(d), match: hashBytes(d) },
  };
}

export function fromCommon(c, base) {
  const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.program ? fromBase64(c.extra.program) : null;
  if (mine?.length === SIZE) { r.mapped.push('the whole program'); return { data: mine, report: r }; }
  const d = base?.length === SIZE ? Uint8Array.from(base) : initProgram(), num = Number.isFinite;
  const set = (k, v, what) => { if (!num(v)) return; const p = BY_KEY.get(k), o = p.options?.map(([x]) => x); p.set(d, clamp(v, o ? o[0] : p.min, o ? o.at(-1) : p.max)); if (what) r.mapped.push(what); };
  const each = (n, v, what) => { for (const s of 'ab') set(`${s}${n}`, v, what); }, u = (n, v, what, m = 15) => { if (num(v)) each(n, m * v, what); };
  // the oscillators
  const oscs = (c.osc || []).filter((o) => o?.wave && o.on !== false && o.level !== 0), noise = oscs.find((o) => o.wave === 'noise');
  let [one, two, ...more] = oscs.filter((o) => o.wave !== 'noise');
  const pitchOf = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0) + (Number(o.fine) || 0) / 100;
  if (one && two) { const up = (x, y) => (((Math.round(pitchOf(y) - pitchOf(x)) % 12) + 12) % 12); if (up(one, two) > 0 && up(two, one) < up(one, two)) [one, two] = [two, one]; const apart = pitchOf(two) - pitchOf(one); if (up(one, two) === 0 && apart - Math.round(apart) > 0.001) [one, two] = [two, one]; } // voice B can only be the lower one of a detuned pair
  const wave = (s, o, semis) => {
    const square = /square|pulse/.test(o.wave), foot = clamp(Math.floor((semis + 12.01) / 12), 0, square ? 3 : 2);
    set(`${s}62`, square ? 1 : 2, 'oscillator waveforms');
    if (square) FEET.forEach((n, i) => set(`${s}${n}`, i === foot ? 15 : 0)); else set(`${s}63`, foot + 1);
    set(`${s}82`, Math.max(1, 12 * (o.level ?? 1)), 'oscillator levels');
    if (!/^(saw|square)$/.test(o.wave)) r.approximated.push(`waveform ${String(o.wave).replace(/^rom:/, '')} as ${square ? 'square' : 'saw'}`);
    if (o.sync) r.dropped.push('oscillator sync'); if (o.pwmDepth) r.dropped.push('pulse width modulation');
    return semis - 12 * (foot - 1);
  };
  set('p21', 0); set('p22', 0); set('a61', 61); set('b61', 0);
  if (one) {
    const off = wave('a', one, pitchOf(one));
    if (Math.abs(off) >= 0.5) r.approximated.push('the tuning of voice A (octaves only)');
    if (two) {
      const p = pitchOf(two) - off, key = Math.ceil(p - 0.275), rest = wave('b', two, key), semi = clamp(rest, 0, 11), fine = clamp((key - p) * 100 / CENT, 0, 15);
      set('p21', semi, 'oscillator pitch'); set('p22', fine, 'detune');
      if (Math.abs(rest - semi) > 0.3 || Math.abs(key - fine * CENT / 100 - p) > 0.04) r.approximated.push('the pitch of voice B: the nearest interval');
    } else { set('b62', 0); set('b61', 61); }
  }
  set('p23', 15 * (noise ? noise.level ?? 1 : 0), noise && 'noise');
  if (more.length) r.dropped.push(`${more.length} more oscillator${more.length > 1 ? 's' : ''}`);
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation');
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push(`${c.voice.mode} mode (the unit is polyphonic only)`);
  if (c.voice?.portamento?.on) r.dropped.push('portamento');
  // the filter and the envelopes, the same for both voices
  const eg = (at, e, what) => { if (!e) return; u(at, e.attack, what); u(at + 1, e.decay); u(at + 2, e.sustain); u(at + 3, e.decay); u(at + 4, e.sustain); u(at + 5, e.release); };
  const f = c.filter;
  if (f) {
    u(71, f.cutoff, 'filter cutoff', 99); u(72, f.resonance, 'resonance');
    if (num(f.keyTrack)) each(73, near(TRACK, Math.max(0, f.keyTrack)), 'filter key track');
    if (num(f.envDepth)) { u(75, Math.max(0, f.envDepth), 'filter envelope depth'); if (f.envDepth < 0) r.dropped.push('negative filter envelope'); }
    eg(31, f.env, 'filter envelope');
    if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
  }
  eg(11, c.amp?.env, 'amplifier envelope');
  // two LFOs with fixed tasks: one for the pitch, one for the filter
  const lfo = (at, from, what) => {
    const n = Math.abs(from?.lfo2 || 0) > Math.abs(from?.lfo1 || 0) ? 2 : 1, depth = Math.abs(from?.[`lfo${n}`] || 0), l = c.lfo?.[n - 1];
    u(at + 2, depth, depth ? what : null); u(at + 3, l?.fade ? 0 : depth); each(at + 5, 2);
    if (!l) return; u(at + 1, l.rate); u(at + 4, l.fade ?? 0);
    if (!depth || !l.wave) return;
    const square = l.wave === 'square'; if (at === 40) each(46, square ? 2 : 1);
    if (l.wave !== 'triangle' && !(at === 40 && square)) r.approximated.push(`LFO waveform ${l.wave} as triangle`);
  };
  lfo(50, c.pitch, 'LFO to pitch'); lfo(40, f, 'LFO to filter');
  if (c.pitch?.envDepth) r.dropped.push('the pitch envelope');
  if (c.amp?.lfo1 || c.amp?.lfo2) r.dropped.push('tremolo');
  // one chorus
  let chorus = 0;
  for (const [key, e] of Object.entries(c.effects || {})) {
    if (!(e?.level > 0)) continue;
    const kind = effectKind(e.type || key);
    if (['chorus', 'flanger', 'ensemble'].includes(kind) && !chorus) { chorus = 1; r[kind === 'chorus' ? 'mapped' : 'approximated'].push(kind === 'chorus' ? 'the chorus' : `${kind} as the chorus`); } else r.dropped.push(e.type ? `${key}: ${e.type}` : key);
  }
  each(81, chorus);
  if (c.velocity) { const x = c.velocity.on === false ? {} : c.velocity.depths || {}; each(17, x['amp level'] ? 1 : 0, 'velocity (on or off)'); each(37, x['filter envelope'] ? 1 : 0); }
  if (c.name) r.dropped.push('the name (programs have numbers only)');
  return { data: d, report: tidyReport(r) };
}
