// The sound of the Juno-106 and of the melody and chord sections of the MKS-7: 18 values, 16 for the sliders and two of
// switches, as both units' messages carry them. The meaning of every bit is from the units' own programs (assigner and voice board);
// docs/devices/roland-juno106.md, roland-mks7.md. The sounds have no names.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy as tidyReport, adsr, hashBytes, clamp } from './translate-helpers.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const SIZE = 18, SW1 = 16, SW2 = 17;
export const G = { lfo: 'LFO', dco: 'DCO', hpf: 'HPF', vcf: 'VCF', vca: 'VCA', env: 'ENV', chorus: 'Chorus', dyna: 'Dynamics' };

// ------------------------------------------------------------------ messages: both units take and the Juno-106 sends these
/** One setting: 0-15 a slider, 16 and 17 the switches. */
export const oneMsg = (ch, n, v) => [0xf0, 0x41, 0x32, ch & 15, n, v & 127, 0xf7];
/** The whole sound; `place` 0-127 as the Juno-106 sends a patch, null for its sliders after MANUAL. */
export const wholeMsg = (ch, d, place = 0) => [0xf0, 0x41, place === null ? 0x31 : 0x30, ch & 15, place ?? 0, ...d, 0xf7];
export const isOwn = (b) => b?.[0] === 0xf0 && b[1] === 0x41 && b[2] >= 0x30 && b[2] <= 0x32 && b[3] < 16 && b.at?.(-1) === 0xf7;
/** {op: 'whole', place (null: MANUAL), data} | {op: 'one', changes: [[n, v]]} | null */
export function parse(b) {
  if (!isOwn(b)) return null;
  const body = Array.from(b.slice(4, -1));
  if (body.some((v) => v > 127)) return null;
  if (b[2] !== 0x32) return body.length === SIZE + 1 ? { op: 'whole', place: b[2] === 0x30 ? body[0] : null, data: Uint8Array.from(body.slice(1)) } : null;
  if (!body.length || body.length % 2) return null;
  const changes = upTo(body.length / 2).map((i) => [body[2 * i], body[2 * i + 1]]);
  return changes.every(([n]) => n < SIZE) ? { op: 'one', changes } : null;
}

// ------------------------------------------------------------------ settings
const fader = (offset, key, label, group, help, more = {}) => ({ key, label, group, offset, size: 1, min: 0, max: 127, control: 'fader', help, ...more });
const choice = (offset, key, label, group, shift, options, help, more = {}) => ({ key, label, group, offset, size: 1, shift, bits: 1, options, help, ...more });
/** The voice board takes 4' before 8', and 16' when neither bit is set. */
const RANGE = { key: 'range', label: 'RANGE', group: G.dco, offset: SW1, size: 1, options: [[1, "16'"], [2, "8'"], [4, "4'"]], get: (d) => (d[SW1] & 4 ? 4 : d[SW1] & 2 ? 2 : 1), set: (d, v) => { d[SW1] = d[SW1] & ~7 | v; }, help: 'The octave of the DCO.' };
const ONOFF = [[0, 'OFF'], [1, 'ON']];
const SHARED = {
  rate: fader(0, 'lfoRate', 'RATE', G.lfo, 'Speed of the LFO.'), delay: fader(1, 'lfoDelay', 'DELAY TIME', G.lfo, 'How long after a key the LFO fades in.'),
  dcoLfo: fader(2, 'dcoLfo', 'LFO', G.dco, 'Vibrato.'), pw: fader(3, 'pw', 'PWM', G.dco, 'The width of the pulse, or how far the LFO moves it.'),
  cutoff: fader(5, 'cutoff', 'FREQ', G.vcf, 'Cutoff frequency.'), reso: fader(6, 'reso', 'RES', G.vcf, 'Resonance.'), vcfEnv: fader(7, 'vcfEnv', 'ENV', G.vcf, 'How far the envelope moves the cutoff.'),
  vcfLfo: fader(8, 'vcfLfo', 'LFO', G.vcf, 'How far the LFO moves the cutoff.'), vcfKey: fader(9, 'vcfKey', 'KYBD', G.vcf, 'How far the cutoff follows the keyboard.'), level: fader(10, 'level', 'LEVEL', G.vca, 'Loudness of the sound.'),
  a: fader(11, 'attack', 'A', G.env, 'Attack time.'), d: fader(12, 'decay', 'D', G.env, 'Decay time.'), s: fader(13, 'sustain', 'S', G.env, 'Sustain level.'), r: fader(14, 'release', 'R', G.env, 'Release time.'),
  pulse: choice(SW1, 'pulse', 'PULSE', G.dco, 3, ONOFF, 'The pulse wave.'), saw: choice(SW1, 'saw', 'SAWTOOTH', G.dco, 4, ONOFF, 'The sawtooth wave.'),
  pwmBy: choice(SW2, 'pwmBy', 'PWM BY', G.dco, 0, [[0, 'LFO'], [1, 'MAN']], 'LFO: it moves the pulse width by the PWM slider. MAN: the slider sets the width.'),
  polarity: choice(SW2, 'polarity', 'ENV POLARITY', G.vcf, 1, [[0, 'Normal'], [1, 'Inverted']], 'Inverted: the envelope lowers the cutoff.'),
  gate: choice(SW2, 'gate', 'VCA BY', G.vca, 2, [[0, 'ENV'], [1, 'GATE']], 'GATE: full level while a key is held.'),
};
const S = SHARED;
/** HPF: 0 is written as 3, 3 as 0. */
const HPF4 = { key: 'hpf', label: 'HPF', group: G.hpf, offset: SW2, size: 1, min: 0, max: 3, control: 'fader', get: (d) => 3 - (d[SW2] >> 3 & 3), set: (d, v) => { d[SW2] = d[SW2] & ~0x18 | (3 - v) << 3; }, help: 'High-pass filter, four positions. 3 takes away most of the bass.' };
const CHORUS3 = { key: 'chorus', label: 'CHORUS', group: G.chorus, offset: SW1, size: 1, options: [[0, 'OFF'], [1, 'I'], [2, 'II']], get: (d) => (d[SW1] & 32 ? 0 : d[SW1] & 64 ? 1 : 2), set: (d, v) => { d[SW1] = d[SW1] & ~0x60 | [32, 64, 0][v]; }, help: 'II is faster than I.' };
export const PARAMS_106 = [
  S.rate, S.delay, RANGE, S.dcoLfo, S.pw, S.pwmBy, S.pulse, S.saw, fader(15, 'sub', 'SUB', G.dco, 'Level of the sub oscillator, an octave lower.'), fader(4, 'noise', 'NOISE', G.dco, 'Level of the noise.'),
  HPF4, S.cutoff, S.reso, S.polarity, S.vcfEnv, S.vcfLfo, S.vcfKey, S.gate, S.level, S.a, S.d, S.s, S.r, CHORUS3,
];
/** What the MKS-7 does with the same bytes (its panel's numbers in the help): the noise slider's place holds the dynamics. */
const NUMBER = { lfoRate: 1, lfoDelay: 2, dcoLfo: 3, pw: 4, cutoff: 5, reso: 6, vcfEnv: 7, vcfLfo: 8, vcfKey: 9, level: 10, attack: 11, decay: 12, sustain: 13, release: 14, dyna: 15, range: 17, pwmBy: 18, pulse: 19, saw: 20, sub: 21, hpf: 22, polarity: 23, gate: 24, chorus: 25, noise: 26 };
export const numbered = (p, n = NUMBER[p.key]) => ({ ...p, number: n, help: `${p.help} Parameter ${n} on the panel.` });
export const PARAMS_MKS7 = [
  S.rate, S.delay, RANGE, S.dcoLfo, S.pw, S.pwmBy, S.pulse, S.saw, { ...fader(15, 'sub', 'SUB', G.dco, 'Level of the sub oscillator, an octave lower.'), max: 3, shift: 5, bits: 2 }, choice(SW2, 'noise', 'NOISE', G.dco, 5, ONOFF, 'Only the melody section has noise, and not while the chord section plays six voices.'),
  choice(SW2, 'hpf', 'HPF', G.hpf, 4, [[1, 'OFF'], [0, 'ON']], 'High-pass filter.'), S.cutoff, S.reso, S.polarity, S.vcfEnv, S.vcfLfo, S.vcfKey, S.gate, S.level, S.a, S.d, S.s, S.r, choice(SW1, 'chorus', 'CHORUS', G.chorus, 5, [[1, 'OFF'], [0, 'ON']], 'One chorus.'),
  { key: 'dyna', label: 'DYNAMICS', group: G.dyna, offset: 4, size: 1, shift: 5, bits: 2, options: [[0, 'OFF'], [1, 'VCA'], [2, 'VCF'], [3, 'VCA and VCF']], help: 'What the velocity of a note changes: the loudness, how far the envelope opens the filter, or both.' },
].map((p) => numbered(p));

/** Cards in the order of the panel, choices over sliders. */
export const rows = (group, ...lists) => ({ group, rows: lists.map((keys) => ({ label: '', keys })) });
export const LAYOUT_106 = [
  rows(G.lfo, ['lfoRate', 'lfoDelay']), rows(G.dco, ['range', 'pwmBy', 'pulse', 'saw'], ['dcoLfo', 'pw', 'sub', 'noise']), rows(G.hpf, ['hpf']), rows(G.vcf, ['polarity'], ['cutoff', 'reso', 'vcfEnv', 'vcfLfo', 'vcfKey']),
  rows(G.vca, ['gate'], ['level']), rows(G.env, ['attack', 'decay', 'sustain', 'release']), rows(G.chorus, ['chorus']),
];
export const LAYOUT_MKS7 = [
  LAYOUT_106[0], rows(G.dco, ['range', 'pwmBy', 'pulse', 'saw', 'noise'], ['dcoLfo', 'pw', 'sub']), ...LAYOUT_106.slice(2), rows(G.dyna, ['dyna']),
];
export const GROUP_INFO = { [G.env]: { envelope: { keys: { attack: 'attack', decay: 'decay', sustain: 'sustain', release: 'release' } } } };

/** Values the unit can hold; a choice as the first of the values that mean it. */
export const tidy106 = (d) => {
  const o = Uint8Array.from({ length: SIZE }, (_, i) => (d[i] ?? 0) & 127); o[SW2] &= 31;
  for (const p of [RANGE, CHORUS3]) p.set(o, p.get(o));
  return o;
};
export const tidyMks7 = (d) => {
  const o = Uint8Array.from({ length: SIZE }, (_, i) => (d[i] ?? 0) & 127); o[4] &= 0x60; o[15] &= 0x60; o[SW1] &= 0x3f; o[SW2] &= 0x37;
  RANGE.set(o, RANGE.get(o));
  return o;
};
const BASE = { range: 2, saw: 1, lfoRate: 60, cutoff: 90, vcfKey: 64, level: 64, decay: 60, sustain: 100, release: 20, pwmBy: 1, chorus: 0 };
export function make106(v = {}) { const d = new Uint8Array(SIZE), { set } = paramIO(PARAMS_106); for (const [k, x] of Object.entries({ ...BASE, hpf: 1, ...v })) set(d, k, x); return d; }
export function makeMks7(v = {}) { const d = new Uint8Array(SIZE), { set } = paramIO(PARAMS_MKS7); for (const [k, x] of Object.entries({ ...BASE, hpf: 1, chorus: 1, ...v })) set(d, k, x); return d; }

/** What a message of the unit makes of the sound on the page. */
export const receive = (tidy) => (raw, d) => {
  const x = parse(raw);
  if (!x) return null;
  if (x.op === 'whole') return tidy(x.data);
  const out = Uint8Array.from(d);
  for (const [n, v] of x.changes) out[n] = v;
  return tidy(out);
};

// ------------------------------------------------------------------ translator
export const FAMILY = 'roland-juno106-tone';
const SPEC = {
  'roland-juno106': { params: PARAMS_106, tidy: tidy106, init: () => make106() },
  'roland-mks7': { params: PARAMS_MKS7, tidy: tidyMks7, init: () => makeMks7() },
};
/** A sound of one of the two as the other plays it best. */
function adapt(d, to, r) {
  const from = paramIO(SPEC[to === 'roland-mks7' ? 'roland-juno106' : 'roland-mks7'].params), o = Uint8Array.from(d), { set } = paramIO(SPEC[to].params);
  const g = (k) => from.get(d, k);
  r.mapped.push('the sound (the Juno-106 and the MKS-7 share it)');
  if (to === 'roland-mks7') {
    set(o, 'dyna', 0); set(o, 'noise', g('noise') ? 1 : 0); set(o, 'sub', Math.round(3 * g('sub') / 127)); set(o, 'hpf', g('hpf') > 1 ? 0 : 1); set(o, 'chorus', g('chorus') ? 0 : 1);
    if (g('noise')) r.approximated.push('the noise level as on (melody section only)');
    if (g('sub') % 127) r.approximated.push('the level of the sub oscillator in four steps');
    if (g('hpf') !== 1) r.approximated.push('the high-pass filter as on or off');
    if (g('chorus')) r.approximated.push(`chorus ${g('chorus') === 1 ? 'I' : 'II'} as the MKS-7's`);
  } else {
    set(o, 'noise', g('noise') ? 64 : 0); set(o, 'sub', Math.round(127 * g('sub') / 3)); set(o, 'hpf', g('hpf') ? 1 : 2); set(o, 'chorus', g('chorus') ? 0 : 1);
    if (g('dyna')) r.dropped.push('dynamics');
    if (g('noise')) r.approximated.push('the noise at half level');
  }
  return SPEC[to].tidy(o);
}
export const translator = (model) => {
  const { params, tidy, init } = SPEC[model], mks = model === 'roland-mks7';
  return {
    toCommon(d) {
      const { get } = paramIO(params), g = (k) => get(d, k), u = (k, m = 127) => g(k) / m, coarse = { 1: -12, 2: 0, 4: 12 }[g('range')], osc = [];
      const e = adsr(u('attack'), u('decay'), u('sustain'), u('release')), dyna = mks ? g('dyna') : 0;
      if (g('saw')) osc.push({ wave: 'saw', coarse, level: 1 });
      if (g('pulse')) osc.push({ wave: 'square', coarse, level: 1, ...(g('pwmBy') ? { pulseWidth: 0.5 - 0.45 * u('pw') } : { pulseWidth: 0.5, pwmDepth: u('pw') }) });
      if (g('sub')) osc.push({ wave: 'square', coarse: coarse - 12, level: u('sub', mks ? 3 : 127) });
      if (g('noise')) osc.push({ wave: 'noise', level: mks ? 0.5 : u('noise') });
      return {
        model: COMMON_MODEL, kind: 'patch', name: '', voice: { mode: 'poly' }, osc,
        pitch: { lfo1: u('dcoLfo'), target: 'osc1+2' },
        filter: { type: 'lpf', slope: 24, cutoff: u('cutoff'), resonance: u('reso'), keyTrack: u('vcfKey'), envDepth: (g('polarity') ? -1 : 1) * u('vcfEnv'), lfo1: u('vcfLfo'), env: e },
        amp: { level: u('level'), env: g('gate') ? adsr(0, 0, 1, 0) : e },
        lfo: [{ wave: 'triangle', rate: u('lfoRate'), fade: u('lfoDelay') }],
        velocity: { on: !!dyna, depths: { 'amp level': dyna & 1 ? 0.7 : 0, 'filter envelope': dyna & 2 ? 0.7 : 0 } },
        effects: { modulation: { type: 'Chorus', level: (mks ? !g('chorus') : g('chorus')) ? 1 : 0, rate: !mks && g('chorus') === 2 ? 0.7 : 0.4 } },
        extra: { family: FAMILY, model, tone: toBase64(d), match: hashBytes(d) },
      };
    },
    fromCommon(c, base) {
      const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.tone ? fromBase64(c.extra.tone) : null;
      if (mine?.length === SIZE) {
        if (c.extra.model !== model && SPEC[c.extra.model]) { const data = adapt(mine, model, r); return { data, report: tidyReport(r) }; }
        r.mapped.push('the whole sound'); return { data: tidy(mine), report: r };
      }
      const d = base?.length === SIZE ? tidy(base) : init(), { get, set } = paramIO(params, r), num = Number.isFinite;
      const u = (k, v, what, m = 127) => { if (num(v)) set(d, k, clamp(Math.round(m * v), 0, m), what || undefined); };
      fromOscs(c, r, d, { get, set, u, mks });
      const f = c.filter, a = c.amp?.env, fe = f?.env, e = a ?? fe;
      if (f) {
        u('cutoff', f.cutoff, 'filter cutoff'); u('reso', f.resonance, 'resonance'); u('vcfKey', f.keyTrack, 'filter key follow'); u('vcfLfo', Math.abs(f.lfo1 || 0), f.lfo1 && 'LFO to the filter');
        if (num(f.envDepth)) { u('vcfEnv', Math.abs(f.envDepth), 'filter envelope depth'); set(d, 'polarity', f.envDepth < 0 ? 1 : 0); }
        if (f.type && f.type !== 'lpf') r.approximated.push(`filter type ${f.type} as low-pass`);
      }
      if (e) {
        // one envelope for both: a plain gate leaves it to the filter
        const flat = a && fe && !(a.attack > 0.02) && (a.sustain ?? 0) > 0.98 && !(a.release > 0.05), use = flat ? fe : e;
        set(d, 'gate', flat ? 1 : 0); u('attack', use.attack, 'envelope'); u('decay', use.decay); u('sustain', use.sustain ?? 0); u('release', use.release ?? 0);
        if (!flat && a && fe && ['attack', 'decay', 'sustain', 'release'].some((k) => Math.abs((a[k] || 0) - (fe[k] || 0)) > 0.05)) r.approximated.push('two envelopes as one: the amplifier\'s');
      }
      u('level', c.amp?.level, 'level');
      if (c.pitch) { u('dcoLfo', Math.abs(c.pitch.lfo1 || 0), c.pitch.lfo1 && 'LFO to the pitch'); if (c.pitch.envDepth) r.dropped.push('the pitch envelope'); }
      const l = c.lfo?.[0];
      if (l) { u('lfoRate', l.rate, 'LFO speed'); u('lfoDelay', l.fade); if (l.wave && l.wave !== 'triangle') r.approximated.push(`LFO ${l.wave} as its own wave`); }
      if (c.lfo?.[1] && [c.pitch, f, c.amp].some((x) => x?.lfo2)) r.dropped.push('the second LFO');
      const deep = c.velocity && c.velocity.on !== false ? Object.entries(c.velocity.depths || {}).filter(([, x]) => x).map(([k]) => k) : [];
      if (mks) { if (c.velocity) set(d, 'dyna', (deep.some((k) => /amp|level|volume/i.test(k)) ? 1 : 0) + (deep.some((k) => /filter|cutoff/i.test(k)) ? 2 : 0), deep.length && 'velocity'); } else if (deep.length) r.dropped.push('velocity');
      fromEffects(c, r, (v, x) => set(d, 'chorus', mks ? (v ? 0 : 1) : v ? ((x.rate ?? 0) > 0.6 ? 2 : 1) : 0, v && 'chorus'));
      rest(c, r);
      return { data: tidy(d), report: tidyReport(r) };
    },
  };
};
const at = (c, o) => ({ 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0)) + 12 * (c.voice?.octave || 0);
/** Oscillators: one pitch with a sawtooth and a pulse, a square an octave lower, noise. */
function fromOscs(c, r, d, { get, set, u, mks }) {
  const list = (c.osc || []).filter((o) => o?.wave && o.level !== 0), noise = list.find((o) => o.wave === 'noise'), tones = list.filter((o) => o.wave !== 'noise'), first = tones[0];
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation');
  if (!list.length) return;
  for (const k of ['pulse', 'saw', 'sub']) set(d, k, 0);
  const pitch = first ? at(c, first) : 0, oct = clamp(Math.round(pitch / 12), -1, 1);
  if (first) { set(d, 'range', { '-1': 1, 0: 2, 1: 4 }[oct], 'the octave'); if (pitch !== 12 * oct) r.approximated.push('oscillator pitch to the octave'); }
  for (const o of tones) {
    const below = pitch - at(c, o), square = /square|pulse|triangle|sine/.test(o.wave);
    if (o !== first && below >= 12) {
      if (get(d, 'sub')) { r.dropped.push('a second sub-oscillator'); continue; }
      const m = mks ? 3 : 127; set(d, 'sub', clamp(Math.round(m * (o.level ?? 0.7)), 1, m), 'sub-oscillator'); if (!square) r.approximated.push(`${o.wave} as the square of the sub`); if (below !== 12) r.approximated.push('a low oscillator an octave down'); continue;
    }
    if (o !== first && below) { r.dropped.push('a second oscillator at another pitch'); continue; }
    if (o !== first && o.fine) r.dropped.push('detune between oscillators (try the chorus)');
    const k = square ? 'pulse' : 'saw';
    if (!/^(square|pulse|saw)$/.test(o.wave)) r.approximated.push(`waveform ${o.wave} as a ${square ? 'pulse' : 'sawtooth'}`);
    if (get(d, k)) { r.dropped.push(`a second ${square ? 'pulse' : 'sawtooth'}`); continue; }
    set(d, k, 1, square ? 'pulse' : 'sawtooth');
    if (square) { const w = Number.isFinite(o.pulseWidth) ? Math.min(o.pulseWidth, 1 - o.pulseWidth) : 0.5, moves = Math.abs(o.pwmDepth || 0); u('pw', moves || (0.5 - w) / 0.45, (moves || w < 0.5) && 'pulse width'); set(d, 'pwmBy', moves ? 0 : 1); }
    if (o.sync) r.dropped.push('oscillator sync');
  }
  if (mks) { set(d, 'noise', noise ? 1 : 0, noise && 'noise'); if (noise) r.approximated.push('the noise level as on (melody section only)'); } else u('noise', noise ? noise.level ?? 0.5 : 0, noise && 'noise');
}
function fromEffects(c, r, chorus) {
  for (const [k, x] of Object.entries(c.effects || {})) {
    if (!x?.level) { if (k === 'modulation' && x) chorus?.(false, x); continue; }
    if (chorus && k === 'modulation' && /chorus|ensemble/i.test(x.type || '')) chorus(true, x); else r.dropped.push(x.type ? `${k}: ${x.type}` : k);
  }
}
function rest(c, r) {
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('mono or unison');
  if (c.voice?.portamento?.on) r.dropped.push('portamento');
}
export const HELP = { at, fromEffects };
