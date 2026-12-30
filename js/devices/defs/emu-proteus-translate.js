// Presets of the E-mu Proteus/1 and /2, Vintage Keys, Orbit, Planet Phatt and Carnaval <-> the shared model (core/mainlib/common.js).
//
// A preset is two instruments (samples), each with its own level, pitch, pan and alternate volume envelope: they become two
// oscillators, the first sounding one gives the amplifier envelope. What moves the pitch and the volume (LFOs, auxiliary
// envelope, velocity) is read from the modulation lists. The Proteus/1 and /2 have no filter, the later units one for each
// instrument. There are no effects but the chorus.
// The models share the numbering, so `extra` carries the values (family "emu-proteus"); an instrument the other one has not is
// matched by name, and a choice it has not is put back.
//
// Assumptions: times are fractions of 0-99, an amount of 127 is full depth; with the alternate envelope off, the instrument's
// own envelope is not known and is left out.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, placeFeatureReported, nearestName, hashBytes, clamp, effectKind } from './translate-helpers.js';
import * as P from './emu-proteus-params.js';

const FAMILY = 'emu-proteus';
const SHAPES = ['sample-hold', 'triangle', 'sine', 'saw', 'square'];
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const u = (v, max = 127) => Math.max(0, Math.min(1, v / max));
const { pri: PRI, sec: SEC } = P.P, I = P.I;
const PWHL = 0, LFO = [7, 8], AUX = 9, VEL = 1, TO = { pitch: 1, volume: 4, cutoff: 34 }, KEY = 0;
/** A filter's name as the shared model's type and slope; null where it has none (EQs, phasers, vocals). */
const kindOf = (name) => { const m = String(name).match(/^(\d)(?: Pole|nd|th).*(Lowpass|Hipass|Bandpass)$/); return m && { type: { Lowpass: 'lpf', Hipass: 'hpf', Bandpass: 'bpf' }[m[2]], slope: 6 * Number(m[1]) }; };

export function proteusTranslator(M, params) {
  const PLAIN = M.plain, listed = (l) => l.list.map(([value, label]) => ({ value, label, id: PLAIN[label] ?? null })), feats = listed(M.layout);
  // (a unit whose instrument names are not known here: they come from the unit)
  if (M.fill) M.fill = (l) => { for (const [v, name] of l.list) (M.names[v >> 8] ??= [])[(v & 255) - 1] = name; feats.splice(0, feats.length, ...listed(l)); };
  const FILTERS = (M.lists.FILTERS ?? []).map(kindOf), FC = [P.P.filter + 1, P.P.filter + 4], byNum = new Map(params.map((p) => [p.num, p]));
  const nameOf = (v) => (v & 255 ? M.names[v >> 8]?.[(v & 255) - 1] ?? null : 'None');
  const plainFallback = { saw: M.saw, square: M.square, triangle: 'Oct 1 Sine', sine: 'Oct 1 Sine' };

  function instrument(id, what, r, choices, key) {
    const text = String(id).replace(/^(rom|sample):/, ''), rom = text !== String(id);
    const own = feats.find((f) => norm(f.label) === norm(text));
    if (own) { r.mapped.push(what); return own.value; }
    const near = rom ? nearestName(text, feats.map((f) => f.label)) : feats.findIndex((f) => f.label === plainFallback[id]);
    const list = near >= 0 ? feats.map((f, i) => (i === near ? { ...f, id: f.id ?? 'relative' } : f)) : feats;
    return placeFeatureReported(r, choices, what, 'osc-wave', id, list, near >= 0 ? list[near].id : 'sine', { param: key });
  }

  function keep(c, d, r, choices) {
    const mps = (id) => id === 'emu-proteusmps', whole = fromBase64(c.extra.preset);
    // (behind value 127 the Proteus MPS has effects, the later units portamento and filters: they do not go to each other)
    const from = c.extra.model !== M.id && (mps(M.id) || mps(c.extra.model)) ? whole.subarray(0, 256) : whole, words = Math.min(from.length, d.length) / 2;
    d.set(from.subarray(0, d.length));
    if (from !== whole) {
      const v = (n) => 2 * n < whole.length && P.word(whole, n);
      if (mps(M.id)) { if (v(130) || v(133)) r.dropped.push('Filter (the unit has none)'); if (v(128) || v(129)) r.dropped.push('Portamento'); if (v(P.P.output)) { P.setWord(d, P.P.output, 0); r.dropped.push('Mix output (the other unit has other outputs)'); } } else if (v(130) || v(142)) r.dropped.push('The two effects of the preset');
    }
    r.mapped.push(`${from.length === d.length ? 'all ' : ''}${words} values (same family: ${c.extra.model})`);
    if (c.extra.model === M.id) return;
    if (P.word(d, P.P.output) && !!M.fx !== (c.extra.model === 'emu-proteusfx')) { P.setWord(d, P.P.output, 0); r.dropped.push('Mix output (the other unit has other outputs)'); }
    if (from.length > d.length) { if ([130, 133].some((n) => P.word(from, n))) r.dropped.push('Filter (the unit has none)'); if ([128, 129].some((n) => P.word(from, n))) r.dropped.push('Portamento'); }
    [[PRI, 'Primary'], [SEC, 'Secondary']].forEach(([base, w], k) => {
      const v = P.word(d, base), ch = P.word(d, base + I.chorus);
      if (v & 255 && !feats.some((f) => f.value === v)) P.setWord(d, base, instrument(`rom:${c.extra.names?.[k] ?? v}`, `${w} instrument`, r, choices, `p${base}`));
      if (ch > (M.chorus || 1)) P.setWord(d, base + I.chorus, 1);
      else if (ch && M.chorus && c.extra.model === 'emu-proteus1') P.setWord(d, base + I.chorus, 8);
    });
    for (let i = 0; i < 3; i++) if (P.word(d, P.P.link + i) >= 0) { P.setWord(d, P.P.link + i, P.OFF); r.dropped.push(`Link ${i + 1} (a preset number of the other unit)`); }
    const choicesOf = (n) => byNum.get(n).options.map(([v]) => v), lost = new Set();
    for (const p of params) {
      const v = P.word(d, p.num);
      if (!p.options || p.num === PRI || p.num === SEC || (p.num >= P.P.link && p.num < P.P.link + 3) || choicesOf(p.num).includes(v)) continue;
      const lfo = p.num === P.P.lfo1 || p.num === P.P.lfo2;
      P.setWord(d, p.num, lfo ? v - 4 : p.num === 130 || p.num === 133 ? 2 : p.num === 38 || p.num === 56 ? 1 : 0); // (the tempo's shapes follow the plain ones)
      if (lfo || p.num >= 130) r.approximated.push(`${p.group}: ${p.label.toLowerCase()} → ${p.options.find(([x]) => x === P.word(d, p.num))[1]}`); else if (p.num !== 38 && p.num !== 56) lost.add(`${p.group}: ${p.label}`);
    }
    for (const x of lost) r.dropped.push(x);
  }

  function toCommon(d) {
    const w = (n) => P.word(d, n), on = [PRI, SEC].filter((b) => w(b) & 255), f = on[0] ?? PRI;
    const routes = Array.from({ length: 8 }, (_, i) => [w(99 + i), w(107 + i)]), keyvel = Array.from({ length: 6 }, (_, i) => [w(81 + i), w(87 + i), w(93 + i)]);
    const routed = (from, to) => routes.some(([a, b]) => a === from && b >= to && b < to + 3);
    const F = P.P.filter + (f === SEC ? 3 : 0), ft = M.second ? FILTERS[w(F)] : null, track = (to) => keyvel.filter(([a, b]) => a === KEY && b >= to && b < to + 3).reduce((x, k) => Math.max(-1, Math.min(1, x + k[2] / 127)), 0);
    const amount = (from, to, v) => (routed(from, to) ? v / 127 : 0), by = (to) => keyvel.filter(([a, b]) => a === VEL && b >= to && b < to + 3).reduce((x, k) => Math.max(-1, Math.min(1, x + k[2] / 127)), 0);
    const bend = w(P.P.bend), wheel = routes.some(([a, b]) => a === PWHL && b === TO.pitch), alt = w(f + I.alt);
    const env = (at) => ({ attack: u(w(at), 99), decay: u(Math.min(99, w(at + 1) + w(at + 2)), 99), sustain: u(w(at + 3), 99), release: u(w(at + 4), 99) });
    const chorus = Math.max(...[PRI, SEC].map((b) => w(b + I.chorus)));
    return {
      model: COMMON_MODEL, kind: 'patch', name: P.presetName(d),
      voice: { mode: w(f + I.solo) ? 'mono' : 'poly', ...(M.second ? { portamento: { on: !!w(P.P.portamento + (f === SEC ? 1 : 0)), time: u(w(P.P.portamento + (f === SEC ? 1 : 0))) } } : {}), ...(bend < 13 && wheel ? { bendUp: bend, bendDown: bend } : {}) },
      osc: [PRI, SEC].map((b) => ({ on: !!(w(b) & 255), wave: PLAIN[nameOf(w(b))] ?? `rom:${nameOf(w(b)) ?? w(b)}`, coarse: w(b + I.coarse), fine: Math.round((w(b + I.fine) / 64) * 100), level: u(w(b + I.volume)) })),
      pitch: { lfo1: amount(LFO[0], TO.pitch, w(68)), lfo2: amount(LFO[1], TO.pitch, w(73)), envDepth: amount(AUX, TO.pitch, w(80)), env: { attack: u(w(75), 99), decay: u(w(77), 99) }, target: 'osc1+2' },
      ...(ft ? { filter: { ...ft, cutoff: u(w(F + 1), 255), resonance: u(w(F + 2), 15), keyTrack: track(TO.cutoff), envDepth: amount(AUX, TO.cutoff, w(80)), lfo1: amount(LFO[0], TO.cutoff, w(68)), lfo2: amount(LFO[1], TO.cutoff, w(73)), env: env(75) } } : {}),
      amp: { level: Math.max(0, ...on.map((b) => u(w(b + I.volume)))), lfo1: amount(LFO[0], TO.volume, w(68)), lfo2: amount(LFO[1], TO.volume, w(73)), pan: on.every((b) => !w(b + I.pan)) ? 'off' : 'manual', ...(alt ? { env: env(f + I.attack) } : {}) },
      lfo: [P.P.lfo1, P.P.lfo2].map((b) => ({ wave: SHAPES[w(b) > 4 ? w(b) - 4 : w(b)] ?? 'triangle', rate: u(w(b + 1)), fade: u(w(b + 2)) })),
      ...(chorus ? { effects: { modulation: { type: 'Chorus', level: M.chorus ? chorus / M.chorus : 0.5 } } } : {}),
      velocity: { on: true, depths: Object.fromEntries([['level', by(TO.volume)], ...(ft ? [['cutoff', by(TO.cutoff)]] : [])].filter(([, x]) => x)) },
      extra: { family: FAMILY, model: M.id, names: [PRI, SEC].map((b) => nameOf(w(b))), preset: toBase64(d), match: hashBytes(d) },
    };
  }

  function fromCommon(c, base) {
    const d = Uint8Array.from(base), r = emptyReport(), choices = [], { set } = paramIO(params, r), p = (n, v, what) => set(d, `p${n}`, v, what);
    if (c.extra?.family === FAMILY && c.extra.preset) { keep(c, d, r, choices); return { data: d, report: tidy(r), choices }; }
    if (c.name) P.setPresetName(d, c.name);
    [12, 13, 14].forEach((n) => p(n, P.OFF)); p(P.P.low, 0); p(P.P.high, 127); p(P.P.xmode, 0);
    for (const b of [PRI, SEC]) { Object.entries({ start: 0, coarse: 0, fine: 0, volume: 127, pan: 0, delay: 0, low: 0, high: 127, alt: 0, solo: 0, chorus: 0, reverse: 0 }).forEach(([k, v]) => p(b + I[k], v)); }
    p(SEC, 0); if (M.second) { p(128, 0); p(129, 0); p(130, 0); p(133, 0); }
    const keyvel = [], routes = [[PWHL, TO.pitch]];
    const finish = () => {
      for (let i = 0; i < 6; i++) { const [s, t, a] = keyvel[i] ?? [VEL, 0, 0]; p(81 + i, s); p(87 + i, t); p(93 + i, a); }
      for (let i = 0; i < 8; i++) { const [s, t] = routes[i] ?? [1 + (i % 4), 0]; p(99 + i, s); p(107 + i, t); }
      return { data: d, report: tidy(r), choices };
    };
    if (c.kind === 'rhythm') {
      const kit = feats.find((f) => M.kits.includes(f.label)) ?? feats[0];
      p(PRI, kit.value); keyvel.push([VEL, TO.volume, 64]);
      r.approximated.push(`Drum kit → ${kit.label}`); r.dropped.push('The drums\' own sounds and settings (the unit has ready-made kits)');
      choices.push({ what: 'Drum kit', wanted: c.name || 'drum kit', kind: 'osc-wave', id: 'rom:drums', options: feats.map((f) => [f.value, f.label]), suggested: kit.value, param: `p${PRI}` });
      return finish();
    }
    const s = (x, max = 127) => clamp((x ?? 0) * max, -max, max), v = c.voice || {}, a = c.amp || {}, ph = c.pitch || {}, bal = c.mix?.balance ?? 0;
    const sounding = (c.osc || []).filter((o) => o && o.on !== false), list = sounding.slice(0, 2);
    if (sounding.length > 2) r.dropped.push('Oscillators beyond two');
    if (!list.length) list.push({ wave: 'saw' });
    list.forEach((o, n) => {
      const b = n ? SEC : PRI, W = n ? 'Secondary' : 'Primary';
      p(b, instrument(o.wave || 'saw', `${W} instrument`, r, choices, `p${b}`));
      let coarse = typeof o.coarse === 'number' ? Math.round(o.coarse) : 0;
      if (typeof o.coarse === 'string') { coarse = o.coarse === 'wide+' ? 24 : -24; r.approximated.push(`Oscillator ${n + 1} range ${o.coarse} → two octaves`); }
      coarse += clamp((v.octave ?? 0) * 12, -24, 24);
      if (Math.abs(coarse) > 36) r.approximated.push(`Oscillator ${n + 1} pitch beyond three octaves: clipped`);
      p(b + I.coarse, clamp(coarse, -36, 36), 'Pitch'); p(b + I.fine, clamp(((o.fine ?? 0) / 100) * 64, -64, 64));
      p(b + I.volume, clamp((o.level ?? (n ? Math.min(1, 1 + bal) : Math.min(1, 1 - bal))) * (a.level ?? 1) * 127, 0, 127), 'Levels');
      if (a.env) { p(b + I.alt, 1); [[I.attack, a.env.attack], [I.hold, 0], [I.decay, a.env.decay], [I.sustain, a.env.sustain ?? 1], [I.release, a.env.release]].forEach(([k, x]) => p(b + k, clamp((x ?? 0) * 99, 0, 99))); r.mapped.push('Amplifier envelope (alternate envelope)'); }
      if (v.mode && v.mode !== 'poly') p(b + I.solo, 1);
    });
    if (v.mode) { r.mapped.push('Voice mode'); if (!['poly', 'mono'].includes(v.mode)) r.approximated.push(`${v.mode} → solo mode`); }
    if (v.portamento?.on) { if (M.second) list.forEach((_, n) => p(128 + n, clamp((v.portamento.time ?? 0.3) * 127, 1, 127), 'Portamento')); else r.dropped.push('Portamento'); }
    if (typeof v.bendUp === 'number') { p(P.P.bend, clamp(Math.abs(v.bendUp), 0, 12), 'Bend range'); if (typeof v.bendDown === 'number' && Math.abs(v.bendDown) !== Math.abs(v.bendUp)) r.dropped.push('Another bend range down'); }
    const fl = M.second && c.filter ? c.filter : {};
    // an LFO has one amount: the pitch's, else the volume's, else the filter's
    [0, 1].forEach((n) => {
      const l = c.lfo?.[n], b = n ? P.P.lfo2 : P.P.lfo1, toPitch = ph[`lfo${n + 1}`], toAmp = a[`lfo${n + 1}`], toCut = fl[`lfo${n + 1}`];
      if (l) {
        if (l.wave) { const i = SHAPES.indexOf(l.wave); p(b, i < 0 ? 1 : i, i < 0 ? undefined : `LFO ${n + 1} shape`); if (i < 0) r.approximated.push(`LFO ${n + 1} ${l.wave} → Tri`); }
        if (l.rate !== undefined) p(b + 1, s(l.rate), `LFO ${n + 1} rate`);
        p(b + 2, s(l.fade)); p(b + 3, 0);
      }
      p(b + 4, s(toPitch || toAmp || toCut || 0));
      if (toPitch) { routes.push([LFO[n], TO.pitch]); r.mapped.push(`LFO ${n + 1} to pitch`); }
      if (toAmp) { routes.push([LFO[n], TO.volume]); if (toPitch) r.approximated.push(`LFO ${n + 1} to volume: the pitch's amount`); else r.mapped.push(`LFO ${n + 1} to volume`); }
      if (toCut) { routes.push([LFO[n], TO.cutoff]); if (toPitch || toAmp) r.approximated.push(`LFO ${n + 1} to the filter: the ${toPitch ? 'pitch' : 'volume'}'s amount`); else r.mapped.push(`LFO ${n + 1} to the filter`); }
    });
    // one auxiliary envelope: the filter's, else the pitch's
    const five = (e, sustain) => [e?.attack, 0, e?.decay, sustain ? e?.sustain ?? 1 : 0, sustain ? e?.release : 0].forEach((x, i) => p(75 + i, clamp((x ?? 0) * 99, 0, 99)));
    p(74, 0);
    if (fl.envDepth) { routes.push([AUX, TO.cutoff]); p(80, s(fl.envDepth), 'Filter envelope (auxiliary)'); five(fl.env, true); if (ph.envDepth) { routes.push([AUX, TO.pitch]); r.approximated.push('Pitch envelope: the filter\'s'); } }
    else if (ph.envDepth) { routes.push([AUX, TO.pitch]); p(80, s(ph.envDepth), 'Pitch envelope (auxiliary)'); five(ph.env); } else p(80, 0);
    const lev = c.velocity?.depths?.level;
    if (c.velocity?.on !== false) { keyvel.push([VEL, TO.volume, s(lev ?? 0.5)]); if (lev) r.mapped.push('Velocity to the level'); }
    const cut = c.velocity?.on !== false ? c.velocity?.depths?.cutoff : 0;
    if (M.second && c.filter) {
      const want = c.filter.type ?? 'lpf', slope = c.filter.slope ?? 24, fit = FILTERS.map((f, i) => [f, i]).filter(([f]) => f).sort((x, y) => (x[0].type !== want) - (y[0].type !== want) || Math.abs(x[0].slope - slope) - Math.abs(y[0].slope - slope))[0];
      list.forEach((_, n) => { const F = FC[n]; p(F - 1, fit[1]); p(F, clamp((c.filter.cutoff ?? 1) * 255, 0, 255)); p(F + 1, clamp((c.filter.resonance ?? 0) * 15, 0, 15)); });
      if (fit[0].type === want && fit[0].slope === slope) r.mapped.push('Filter'); else r.approximated.push(`Filter ${want} ${slope} dB → ${M.lists.FILTERS[fit[1]]}`);
      if (c.filter.keyTrack) { keyvel.push([KEY, TO.cutoff, s(c.filter.keyTrack)]); r.mapped.push('Filter key track'); }
      if (cut) { keyvel.push([VEL, TO.cutoff, s(cut)]); r.mapped.push('Velocity to the filter'); }
    } else if (c.filter && ((c.filter.cutoff ?? 1) < 1 || c.filter.envDepth || c.filter.resonance)) r.dropped.push('Filter (the unit has none)');
    if (c.osc?.some((o) => o?.sync)) r.dropped.push('Oscillator sync');
    if (c.osc?.some((o) => o?.pulseWidth !== undefined || o?.pwmDepth)) r.dropped.push('Pulse width');
    if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring / cross modulation');
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    for (const [k, e] of Object.entries(c.effects || {})) {
      if (!e || e.on === false || (e.level ?? 1) <= 0) continue;
      if (k !== 'reverb' && k !== 'delay' && effectKind(e.type) === 'chorus') { list.forEach((_, n) => p((n ? SEC : PRI) + I.chorus, M.chorus ? clamp((e.level ?? 0.5) * M.chorus, 1, M.chorus) : 1)); r.approximated.push(`Effect ${e.type} → Chorus`); } else r.dropped.push(`Effect ${e.type || k}`);
    }
    return finish();
  }
  return { toCommon, fromCommon };
}
