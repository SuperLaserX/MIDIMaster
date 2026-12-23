// Waldorf Streichfett sound <-> the shared synth model (core/mainlib/common.js).
//
// Two sections: the string machine (a saw-like divider sound with fixed registers, an octave switch and the ensemble)
// and the Solo section (five tones that blend into each other, its own envelope and tremolo). There is no filter, and
// the shared model has one volume envelope: the louder section gives it. A Streichfett sound comes back exactly from
// `extra`; elsewhere what this instrument has no value for is listed as dropped.

import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes, featureChoice, byteApply, effectKind } from './translate-helpers.js';

const FAMILY = 'waldorf-streichfett';
const USED = 18;
const REG = ['Violin', 'Viola', 'Cello', 'Brass', 'Organ', 'Choir'];
const TONE = ['Bass', 'E-Piano', 'Clavi', 'Synth', 'Pluto'];
const at = (list, i) => Math.round((i * 127) / (list.length - 1));
const nearest = (list, v) => list[Math.round((v / 127) * (list.length - 1))];
const VIBRATO = 0.2; // share of the model's pitch depth taken for a full wheel (an estimate)
// words in other makers' wave names, tried in this order: [pattern, section, place in its list]
const WORDS = [
  [/e\.?[ -]?p(iano)?\b|rhodes|tine|wurl|piano|bell|vibe|marimba/i, 'solo', 1], [/clav|harpsi|guitar|pluck/i, 'solo', 2], [/bass(?!oon)/i, 'solo', 0], [/pluto/i, 'solo', 4],
  [/viola/i, 'strings', 1], [/cello|contrabass/i, 'strings', 2], [/violin|string|str\b/i, 'strings', 0], [/brass|trumpet|trombone|horn|sax/i, 'strings', 3],
  [/organ|flute|pipe/i, 'strings', 4], [/choir|voice|vox|vocal|aah|ooh/i, 'strings', 5], [/synth|lead/i, 'solo', 3],
];

export function toCommon(d) {
  const bal = d[13];
  const strings = bal <= 64 ? 1 : (127 - bal) / 63;
  const solo = bal >= 64 ? 1 : bal / 64;
  const osc = [];
  if (strings) for (const coarse of [[0], [0, 12], [12]][d[1]]) osc.push({ on: true, wave: `rom:${nearest(REG, d[0])}`, coarse, fine: 0, level: strings });
  if (solo) osc.push({ on: true, wave: `rom:${nearest(TONE, d[6])}`, coarse: d[6] <= 16 ? -12 : 0, fine: 0, level: solo });
  const fx = {};
  if (d[3]) fx.modulation = { type: 'chorus', level: 1 };
  if (d[15]) fx[d[3] ? 'phaser' : 'modulation'] = { type: 'phaser', level: unit(d[15]) };
  if (d[16]) fx.reverb = { type: 'reverb', level: unit(d[16]) };
  return {
    model: COMMON_MODEL, kind: 'patch', voice: { mode: 'poly' }, osc,
    pitch: { lfo1: unit(d[17]) * VIBRATO, lfo2: 0, envDepth: 0 },
    amp: {
      level: 1, lfo1: solo > strings ? unit(d[7]) : 0, lfo2: 0, pan: 'off',
      env: solo > strings
        ? { attack: Math.max(0, (d[11] - 32) / 95), decay: unit(d[12]), sustain: d[10] ? 1 : 0, release: unit(d[12]) }
        : { attack: unit(d[4]), decay: 1, sustain: 1, release: unit(d[5]) },
    },
    effects: fx,
    extra: { family: FAMILY, program: toBase64(d.slice(0, USED)), match: hashBytes(d.slice(0, USED)) },
  };
}

export function fromCommon(c, base) {
  const d = Uint8Array.from(base);
  const r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.program) {
    d.set(fromBase64(c.extra.program).subarray(0, USED));
    r.mapped.push('the whole sound (the same instrument)');
    return { data: d, report: r };
  }
  const choices = [];
  const num = (v) => typeof v === 'number' && Number.isFinite(v);
  const set = (i, v, what) => { d[i] = v; if (what) r.mapped.push(what); };
  const env = c.amp?.env || {};
  const dies = num(env.sustain) && env.sustain < 0.25;

  // each oscillator goes to a section: by the name of its wave, else by the envelope (dying away: Solo)
  const found = { strings: [], solo: [] };
  for (const o of (c.osc || []).filter((x) => x && x.on !== false && x.level !== 0)) {
    if (o.wave === 'noise') { r.dropped.push('Noise'); continue; }
    const name = String(o.wave || 'saw').replace(/^(rom|sample):/, '');
    const hit = WORDS.find(([re]) => re.test(name));
    const section = hit ? hit[1] : dies ? 'solo' : 'strings';
    found[section].push({ o, name, place: hit ? hit[2] : section === 'solo' ? 3 : 0, exact: (section === 'solo' ? TONE : REG).includes(name) });
  }
  const place = (section, byte, list, what) => {
    const x = found[section][0];
    if (!x) return;
    d[byte] = at(list, x.place);
    if (x.exact) { r.mapped.push(what); return; }
    r.approximated.push(`${what} ${x.name} → ${list[x.place]}`);
    choices.push(featureChoice(what, 'osc-wave', x.o.wave, list.map((n, i) => [at(list, i), n]), d[byte], { apply: byteApply(byte) }));
  };
  place('strings', 0, REG, 'Registration');
  place('solo', 6, TONE, 'Tone');
  const loud = (l) => Math.max(0, ...l.map(({ o }) => (num(o.level) ? o.level : 1)));
  const [a, b] = [loud(found.strings), loud(found.solo)];
  if (a || b) {
    set(13, a >= b ? Math.round((64 * b) / a) : Math.round(127 - (63 * a) / b), 'Balance');
    const semi = (o) => (o.coarse === 'wide+' ? 24 : o.coarse === 'wide-' ? -24 : o.coarse || 0);
    const up = found.strings.map(({ o }) => semi(o) >= 7);
    set(1, up.length && up.every(Boolean) ? 2 : up.some(Boolean) ? 1 : 0, up.length ? 'Octaves' : null);
    if ([...found.strings, ...found.solo].some(({ o }) => semi(o) % 12 || o.fine)) r.dropped.push('Oscillator tuning (octaves only)');
    if ([...found.strings, ...found.solo].some(({ o }) => o.sync || o.pwmDepth)) r.dropped.push('Sync and pulse width modulation');
  }

  // one envelope for whichever sections sound
  if (c.amp?.env) {
    if (a || !b) { set(4, fromUnit(env.attack), 'Crescendo'); set(5, fromUnit(env.release), 'Release'); if (dies) r.approximated.push('Volume decay: the strings always sustain'); }
    if (b) {
      set(11, env.attack > 0.02 ? 32 + Math.round(Math.min(1, env.attack) * 95) : 32, 'Attack');
      set(10, dies ? 0 : 1); set(12, fromUnit(dies ? env.decay : env.release), 'Decay / Release');
      if (!dies && num(env.sustain) && env.sustain < 1) r.approximated.push('Sustain level → full');
    }
  }
  if (c.amp?.lfo1 || c.amp?.lfo2) { if (b) set(7, fromUnit(Math.abs(c.amp.lfo1 || c.amp.lfo2)), 'Tremolo'); else r.dropped.push('Tremolo (Solo section only)'); }
  const vib = Math.abs(c.pitch?.lfo1 || c.pitch?.lfo2 || 0);
  if (vib) { set(17, Math.max(1, fromUnit(Math.min(1, vib / VIBRATO)))); r.approximated.push('Pitch LFO → Vibrato'); }
  if (c.pitch?.envDepth) r.dropped.push('Pitch envelope');

  const f = c.filter;
  if (f && ((num(f.cutoff) && f.cutoff < 0.98) || f.envDepth || f.lfo1 || f.lfo2)) r.dropped.push('Filter (there is none)');
  if (c.voice?.mode && c.voice.mode !== 'poly') r.approximated.push(`${c.voice.mode === 'unison' ? 'Unison' : 'Mono'} → polyphonic`);
  if (c.voice?.portamento?.on) r.dropped.push('Portamento');
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring and cross modulation');
  if (c.effects) {
    set(3, 0); set(15, 0); set(16, 0);
    for (const [k, e] of Object.entries(c.effects)) {
      if (!e || !((e.level ?? 0) > 0)) continue;
      const kind = effectKind(e.type || k);
      if (kind === 'reverb') set(16, fromUnit(e.level), 'Reverb');
      else if (kind === 'phaser') set(15, fromUnit(e.level), 'Phaser');
      else if (kind === 'chorus' || kind === 'flanger') { set(3, 1); set(2, 1); r.approximated.push(`${e.type || k} → Ensemble`); }
      else r.dropped.push(`Effect ${e.type || k}`);
    }
  }
  if (c.velocity?.on !== false && Object.values(c.velocity?.depths || {}).some(Boolean)) r.dropped.push('Velocity (not on the Streichfett)');
  if (Object.values(c.controller?.depths || {}).some(Boolean)) r.dropped.push('Controller depths');
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  return { data: d, report: tidy(r), choices };
}
