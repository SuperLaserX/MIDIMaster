// Korg volca nubass <-> the shared synth model (core/mainlib/common.js).
//
// The sound the editor keeps is the eleven knobs MIDI reaches (CC 40-50, in that order): one vacuum-tube oscillator
// (VTO PITCH, SATURATION, LEVEL), a low-pass filter with PEAK and an attack / decay EG on the cutoff (EG INT), the
// ACCENT amount, and the LFO (RATE, INT; its target is a panel switch, CUTOFF after a reset). The wave, LFO wave and
// target, sustain, DRIVE, TONE and VOLUME have no MIDI message: they are not in the sound. Between nubass sounds the
// bytes travel whole (extra, family "korg-volca-nubass"); a pattern travels whole between nubass units only.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';

export const FAMILY = 'korg-volca-nubass';
const SOUND = ['pitch', 'saturation', 'level', 'cutoff', 'peak', 'attack', 'decay', 'egInt', 'accent', 'lfoRate', 'lfoInt'];
const I = Object.fromEntries(SOUND.map((k, i) => [k, i]));
const u = (v) => Math.round((v / 127) * 1000) / 1000;
const ok = (v) => typeof v === 'number' && Number.isFinite(v);
const to127 = (v) => Math.max(0, Math.min(127, Math.round(v * 127)));

/**
 * VTO PITCH: the cents a CC value sets (0x0800E708): m = |cc - 64|, 0-6 none, then 8, 10, 20, 25 cents a step up to
 * +-1200 (m 63 and 64). Table 0x080194B4: [first m, last m, cents a step, cents at the start].
 */
const PITCH_TABLE = [[0, 6, 0, 0], [7, 16, 8, 0], [17, 18, 10, 80], [19, 23, 20, 100], [24, 62, 25, 200]];
export function pitchCents(cc) {
  const m = Math.abs(cc - 64);
  const sign = cc < 64 ? -1 : 1;
  if (m > 62) return sign * 1200;
  const t = PITCH_TABLE.find(([a, b]) => m >= a && m <= b);
  // the firmware subtracts the row's own start before the next row's: rows 2-4 start one below their first m
  const start = [0, 7, 16, 18, 23][PITCH_TABLE.indexOf(t)];
  return sign * ((m - start) * t[2] + t[3]) + 0; // + 0: no -0 in the dead zone
}
/** The CC value nearest to a number of cents (the smaller CC of a tie). */
export function ccForCents(c) {
  let best = 64;
  for (let v = 0; v < 128; v++) if (Math.abs(pitchCents(v) - c) < Math.abs(pitchCents(best) - c)) best = v;
  return best;
}

export function soundTranslator() {
  function toCommon(d) {
    const g = (k) => d[I[k]];
    const cents = pitchCents(g('pitch'));
    return {
      model: COMMON_MODEL, kind: 'patch',
      voice: { mode: 'mono' },
      osc: [{ coarse: Math.trunc(cents / 100), fine: cents % 100, level: u(g('level')) }],
      filter: { type: 'lpf', cutoff: u(g('cutoff')), resonance: u(g('peak')), envDepth: u(g('egInt')), lfo1: u(g('lfoInt')), env: { attack: u(g('attack')), decay: u(g('decay')) } },
      amp: { level: u(g('level')) },
      lfo: [{ rate: u(g('lfoRate')) }],
      extra: { family: FAMILY, model: FAMILY, sound: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)), saturation: u(g('saturation')), accent: u(g('accent')) },
    };
  }

  function fromCommon(c, base) {
    const d = Uint8Array.from(base);
    const r = emptyReport();
    if (c?.extra?.family === FAMILY && c.extra.sound) {
      const src = fromBase64(c.extra.sound);
      if (src.length === d.length) { r.mapped.push('the whole sound (volca nubass)'); return { data: src, report: r }; }
    }
    const set = (k, v, what) => { if (ok(v)) { d[I[k]] = to127(Math.max(0, Math.min(1, v))); r.mapped.push(what); } };
    const oscs = (c?.osc || []).filter((o) => o && o.on !== false);
    const o = oscs[0];
    if (o) {
      const cents = (ok(o.coarse) ? o.coarse * 100 : 0) + (ok(o.fine) ? o.fine : 0);
      if (Math.abs(cents) > 1200) r.approximated.push(`pitch ${cents} cents → ${cents < 0 ? -1200 : 1200} (VTO PITCH reaches an octave)`);
      d[I.pitch] = ccForCents(Math.max(-1200, Math.min(1200, cents)));
      r.mapped.push('pitch');
      if (o.wave && !/^(saw|square|pulse)$/.test(String(o.wave))) r.dropped.push(`wave ${o.wave} (the VTO is saw or square, a panel switch)`);
      else if (o.wave) r.dropped.push('wave (a panel switch: FUNC + step 1)');
      if (oscs.length > 1) r.dropped.push(`${oscs.length - 1} oscillator(s) beyond one`);
    }
    set('level', c?.amp?.level ?? o?.level, 'level');
    const f = c?.filter || {};
    if (f.type && f.type !== 'lpf') r.approximated.push(`${f.type} filter → the low-pass`);
    set('cutoff', f.cutoff, 'cutoff');
    set('peak', f.resonance, 'peak (resonance)');
    if (ok(f.envDepth)) { set('egInt', Math.abs(f.envDepth), 'EG INT'); if (f.envDepth < 0) r.approximated.push('negative filter envelope depth (EG INT is one way)'); }
    set('attack', f.env?.attack, 'EG attack');
    set('decay', f.env?.decay ?? f.env?.release, 'EG decay');
    if (ok(f.env?.sustain) && f.env.sustain > 0) r.dropped.push('filter sustain (SUSTAIN is a panel switch)');
    const depth = ok(f.lfo1) ? f.lfo1 : ok(c?.pitch?.lfo1) ? c.pitch.lfo1 : ok(c?.amp?.lfo1) ? c.amp.lfo1 : null;
    if (ok(depth)) { set('lfoInt', Math.abs(depth), 'LFO INT'); if (!ok(f.lfo1)) r.approximated.push('LFO depth on pitch or level → LFO INT (the target is a panel switch)'); }
    set('lfoRate', c?.lfo?.[0]?.rate, 'LFO rate');
    if (ok(c?.extra?.saturation)) set('saturation', c.extra.saturation, 'saturation');
    if (ok(c?.extra?.accent)) set('accent', c.extra.accent, 'accent');
    if (c?.effects?.delay?.level || c?.effects?.reverb?.level || c?.effects?.modulation?.level) r.dropped.push('effects (the nubass has none)');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}

/** A pattern: the nubass's own memory, not a sound. Whole between nubass units; dropped for any other device. */
export function patternTranslator(init) {
  const fam = `${FAMILY}-pattern`;
  return {
    toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: 'Pattern', extra: { family: fam, model: FAMILY, memory: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) } }),
    fromCommon: (c, base) => {
      const r = emptyReport();
      const size = init().length;
      if (c?.extra?.family === fam && c.extra.memory) {
        const d = fromBase64(c.extra.memory);
        if (d.length === size) { r.mapped.push('the whole pattern (volca nubass)'); return { data: d, report: r }; }
      }
      r.dropped.push('pattern of another device (it does not translate)');
      return { data: Uint8Array.from(base?.length === size ? base : init()), report: tidy(r) };
    },
  };
}
