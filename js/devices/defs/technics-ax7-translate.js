// SX-AX7, AX5 and AX3 sounds to and from the common sound format. A sound is an attack sample on two looped bodies, each body with its own
// envelope; the unit has no filter. Its 16 attacks and 16 bodies carry only numbers in the program, so they keep those as names. The three
// groups (Solo, Poly, Bass) and the three models share the format: between them a sound goes over whole.
import { COMMON_MODEL, emptyReport, unit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, adsr, hashBytes, clamp, paramIO } from './translate-helpers.js';
import * as F from './technics-ax7-format.js';

const FAMILY = 'technics-ax', num = Number.isFinite, own = (d) => { const c = F.legalSound(d); c[31] = 0; return c; };
const near = (list, v) => list.reduce((b, x, i) => (Math.abs(x - v) < Math.abs(list[b] - v) ? i : b), 0);
const { interval: INTERVALS, octave: OCTAVES } = F.semitones;
const ROM = { attack: 'Technics attack', low: 'Technics body', high: 'Technics body' }, KINDS = Object.keys(ROM);
/** Which of the sources a wave of the common format names: {kind, source, variation}, or null. */
function sourceOf(wave) { const m = /^rom:Technics (attack|body) (\d+)(?:-(\d+))?$/.exec(wave ?? ''); return m ? { kind: m[1], source: clamp(Number(m[2]), 1, 16), variation: clamp(Number(m[3] ?? 0), 0, 9) } : null; }

export const toCommon = (group) => (d) => {
  const { get } = paramIO(F.SOUND_PARAMS), g = (k) => get(d, k), n = (k) => unit(g(k), 9), vib = g('vibType') && n('vibDepth'), trem = group === 'poly' && g('tremType') && n('tremDepth');
  const osc = KINDS.filter((k) => g(`${k}Level`)).map((k) => ({ wave: `rom:${ROM[k]} ${g(`${k}Source`)}-${g(`${k}Variation`)}`, coarse: k === 'high' ? INTERVALS[g('interval')] : 0, fine: 0, level: n(`${k}Level`) }));
  const env = g('lowLevel') || !g('highLevel') ? 'low' : 'high';
  return {
    model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: group === 'poly' ? 'poly' : 'mono', octave: OCTAVES[g('octave')] / 12 }, osc,
    ...(vib ? { pitch: { lfo1: vib } } : {}), amp: { level: n('level'), pan: 'off', ...(trem ? { lfo2: trem } : {}), env: adsr(...['Attack', 'Decay', 'Sustain', 'Release'].map((s) => n(`${env}${s}`))) },
    lfo: [{ wave: 'sine', rate: n('vibSpeed'), fade: n('vibDelay') }, { wave: 'sine', rate: n('tremSpeed'), fade: n('tremDelay') }],
    extra: { family: FAMILY, model: FAMILY, sound: toBase64(own(d)), match: hashBytes(own(d)) },
  };
};

export const fromCommon = (group) => (c, base) => {
  const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.sound ? fromBase64(c.extra.sound) : null;
  if (mine?.length === F.SOUND) { r.mapped.push('the whole sound'); return { data: F.legalSound(mine), report: r }; }
  const d = base?.length === F.SOUND ? F.legalSound(base) : F.initSound(), io = paramIO(F.SOUND_PARAMS, r), set = (k, v, what) => io.set(d, k, v, what), nine = (v) => (num(v) ? clamp(9 * v, 0, 9) : undefined);
  const list = (c.osc || []).filter((o) => o?.wave && o.on !== false && o.level !== 0), known = list.map((o) => sourceOf(o.wave)), semis = (o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0));
  const attack = known.findIndex((s) => s?.kind === 'attack'), bodies = list.map((o, i) => [o, known[i]]).filter((_, i) => i !== attack);
  if (attack >= 0) { set('attackSource', known[attack].source, 'attack'); set('attackVariation', known[attack].variation); set('attackLevel', nine(list[attack].level ?? 1)); } else if (list.length) set('attackLevel', 0);
  ['low', 'high'].forEach((k, i) => {
    const hit = bodies[i]; if (!hit) { if (list.length) set(`${k}Level`, 0); return; } const [o, s] = hit; set(`${k}Level`, Math.max(1, nine(Math.min(1, o.level ?? 1))), 'levels');
    if (s) { set(`${k}Source`, s.source, 'bodies'); set(`${k}Variation`, s.variation); } else r.approximated.push(`waveform ${String(o.wave).replace(/^(rom|sample):/, '')} as body ${io.get(d, `${k}Source`)}`);
    if (o.sync) r.dropped.push('oscillator sync'); if (o.pulseWidth !== undefined || o.pwmDepth) r.dropped.push('pulse width');
  });
  if (bodies.length > 2) r.dropped.push(`${bodies.length - 2} more oscillators`);
  if (bodies.length) {
    const low = semis(bodies[0][0]), oct = OCTAVES[near(OCTAVES, 12 * (Number(c.voice?.octave) || 0) + low)]; set('octave', OCTAVES.indexOf(oct), 'octave'); if (low % 12) r.approximated.push('the pitch (octaves only)');
    if (bodies[1]) { const want = semis(bodies[1][0]) - low, at = near(INTERVALS, want); set('interval', at, 'interval'); if (INTERVALS[at] !== want) r.approximated.push('the interval of the second oscillator'); }
    const cents = Math.max(...bodies.slice(0, 2).map(([o]) => Math.abs(Number(o.fine) || 0))); if (cents) { set('detune', clamp(cents / 5, 1, 9)); r.approximated.push('detune'); }
  }
  const env = c.amp?.env; if (env) for (const k of ['low', 'high']) for (const s of ['attack', 'decay', 'sustain', 'release']) set(`${k}${s[0].toUpperCase()}${s.slice(1)}`, nine(env[s]), 'envelope');
  if (num(c.amp?.level)) set('level', nine(c.amp.level), 'level');
  const move = (k, depth, what) => {
    const [[amount, n]] = [[depth?.lfo1, 0], [depth?.lfo2, 1]].map(([v, i]) => [Math.abs(v || 0), i]).sort((a, b) => b[0] - a[0]); if (!amount) { set(`${k}Type`, 0); return; }
    const l = c.lfo?.[n] ?? {}; if (!io.get(d, `${k}Type`)) set(`${k}Type`, 1); set(`${k}Depth`, Math.max(1, nine(Math.min(1, amount))), what); set(`${k}Speed`, nine(l.rate)); set(`${k}Delay`, nine(l.fade)); if (l.wave && l.wave !== 'sine') r.approximated.push(`${what} waveform`);
  };
  move('vib', c.pitch, 'vibrato'); if (group === 'poly') move('trem', c.amp, 'tremolo'); else if (c.amp?.lfo1 || c.amp?.lfo2) r.dropped.push('tremolo (only for Poly sounds)');
  if (c.filter) r.dropped.push('the filter'); if (c.pitch?.envDepth) r.dropped.push('the pitch envelope'); if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation');
  if (c.voice?.portamento?.on) r.dropped.push('portamento (a setting of the part)'); for (const [what, e] of Object.entries(c.effects || {})) if (e?.level > 0) r.dropped.push(e.type ? `${what}: ${e.type}` : what);
  if (c.name) r.dropped.push('the name'); return { data: F.legalSound(d), report: tidy(r) };
};
