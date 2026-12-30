// Nord C1 and C2 programs <-> the shared synth model (core/mainlib/common.js): the upper manual's drawbars or stops are sine
// partials at their pitches. Between two editors of the same model a program comes back exactly from `extra`.
import { COMMON_MODEL, emptyReport, unit, fromUnit, bipolar, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { get, set, range } from './clavia-nordc-data.js';
import { REVERBS, VIBRATOS } from './clavia-nordc-params.js';

const SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36], TABS = [-12, -12, 0, 0, 0, 0, 12, 12, 19];
/** Pitch of each drawbar or stop of the upper manual by model; null: a filter, not a pitch. A mixture counts with its lowest tone. */
const PITCH = { c1: [SEMIS, [-12, 0, 12, 24, 31, null, null], TABS], c2: [SEMIS, [-12, 0, 12, 24, 19, 28, 36, null, null], TABS, [0, 0, 12, 12, 19, 24, 0, 24, 0]] };
const LETTER = { c1: 'bvf', c2: 'bvfp' };
const num = (v) => typeof v === 'number' && Number.isFinite(v);

export function translator(k, F, DATA) {
  const two = k === 'c2', family = `clavia-nord${k}`, g = (d, id) => get(d, F[id]), w = (d, id, v) => set(d, F[id], v);
  const preset = (d) => { const m = g(d, 'organ'); return 1 + g(d, m === 3 ? 'selP' : `sel${'BVF'[m]}U`); };
  const barOf = (d, i) => `${LETTER[k][g(d, 'organ')]}U${preset(d)}${i + 1}`;
  const onId = (d, id) => (two ? `${id}${'BVFP'[g(d, 'organ')]}` : id), on = (d, id) => g(d, onId(d, id)) === 1, turn = (d, id, v) => w(d, onId(d, id), v);
  const tempo = (d) => (two ? g(d, 'tempo') / 16129 : unit(g(d, 'tempo')));
  const category = () => 'organ';

  function toCommon(d) {
    const m = g(d, 'organ'), sp = g(d, 'speaker'), heard = !(two && m === 3), vib = m === 0 ? g(d, 'vibBOnU') : m === 3 ? g(d, `tremU${preset(d)}`) : g(d, m === 1 ? 'vibVOn' : 'vibFOn');
    const osc = PITCH[k][m].flatMap((s, i) => { if (s == null) return []; const f = F[barOf(d, i)], v = get(d, f) / f.max; return [{ on: v > 0, wave: 'sine', coarse: s, fine: 0, level: v }]; });
    const mode = two ? VIBRATOS[g(d, ['vibB', 'vibV', 'vibF', 'trem'][m])] : m === 0 ? VIBRATOS[g(d, 'vibB')] : m === 2 ? ['V1', 'C1', 'V2', 'C2'][g(d, 'vibF')] : 'V1';
    const effects = {
      ...(vib ? { modulation: { type: m === 3 ? 'tremolo' : mode[0] === 'C' ? 'chorus' : 'vibrato', level: Number(mode[1]) / 3 } } : {}),
      ...(heard && sp === 1 ? { rotary: { type: 'rotary', level: 1 } } : {}),
      ...(heard && on(d, 'driveOn') ? { distortion: { type: 'overdrive', level: unit(g(d, 'drive')) } } : {}),
      ...(on(d, 'delayOn') ? { delay: { type: 'delay', level: unit(g(d, 'amount')), feedback: (g(d, 'feedback') + 1) / 5, time: 1 - tempo(d) } } : {}),
      ...(on(d, 'verbOn') ? { reverb: { type: REVERBS[g(d, 'verb')].toLowerCase(), level: unit(g(d, 'wet')) } } : {}),
    };
    return {
      model: COMMON_MODEL, kind: 'patch', name: DATA.nameOf(d), voice: { mode: 'poly' }, osc,
      amp: { level: 1, lfo1: 0, lfo2: 0, pan: 'off', env: { attack: 0, decay: 0, sustain: 1, release: 0 } },
      ...(on(d, 'eqOn') ? { tone: { bass: bipolar(g(d, 'bass')), treble: bipolar(g(d, 'treble')) } } : {}),
      effects, extra: { family, model: family, match: hashBytes(d), program: toBase64(d) },
    };
  }

  function fromCommon(c, base) {
    const r = emptyReport();
    if (c.extra?.family === family && c.extra.program) {
      const d = fromBase64(c.extra.program);
      if (d.length === DATA.SIZE) { r.mapped.push('the whole program (the same instrument)'); return { data: d, report: tidy(r), choices: [] }; }
    }
    const d = base?.length === DATA.SIZE ? Uint8Array.from(base) : DATA.init('Init'), bars = Array(9).fill(0);
    let far = false;
    for (const o of (c.osc || []).filter((x) => x && x.on !== false && (x.level ?? 1) > 0)) {
      if (o.wave === 'noise') { r.dropped.push('Noise'); continue; }
      const semi = num(o.coarse) ? o.coarse : 0, near = SEMIS.map((s, i) => [Math.abs(s - semi), i]).sort((x, y) => x[0] - y[0])[0];
      if (near[0] || o.wave !== 'sine') far = true;
      bars[near[1]] = Math.max(bars[near[1]], Math.round(8 * Math.min(1, o.level ?? 1)));
    }
    w(d, 'organ', 0); w(d, 'selBU', 0);
    if (bars.some(Boolean)) bars.forEach((v, i) => w(d, `bU1${i + 1}`, v));
    (far ? r.approximated : r.mapped).push(far ? 'Oscillators \u2192 drawbars (sine tones at fixed pitches)' : 'Drawbars');
    for (const id of ['vibBOnU', 'speaker', 'perc1']) w(d, id, 0);
    for (const id of ['driveOn', 'delayOn', 'eqOn', 'verbOn']) turn(d, id, 0);
    if (c.tone && (num(c.tone.bass) || num(c.tone.treble))) { w(d, 'bass', fromBipolar(c.tone.bass ?? 0)); w(d, 'treble', fromBipolar(c.tone.treble ?? 0)); w(d, 'mid', 64); turn(d, 'eqOn', 1); r.mapped.push('Bass and treble'); }
    for (const [key, e] of Object.entries(c.effects || {})) {
      if (!e || (e.level ?? 0) <= 0) continue;
      const t = String(e.type || key).toLowerCase(), third = Math.max(0, Math.min(2, Math.ceil(e.level * 3) - 1)), ok = () => r.mapped.push(`Effect ${t}`);
      if (/rotary|leslie/.test(t)) { w(d, 'speaker', 1); ok(); }
      else if (/vibr|chor|ensemble/.test(t)) { w(d, 'vibB', 2 * third + (/vibr/.test(t) ? 0 : 1)); w(d, 'vibBOnU', 1); ok(); }
      else if (/dist|drive|fuzz|amp/.test(t)) { w(d, 'drive', fromUnit(e.level)); turn(d, 'driveOn', 1); ok(); }
      else if (/delay|echo/.test(t)) { w(d, 'amount', fromUnit(e.level)); w(d, 'feedback', Math.max(0, Math.min(3, Math.round((e.feedback ?? 0.4) * 5) - 1))); if (num(e.time)) { const v = fromUnit(1 - e.time); w(d, 'tempo', two ? v * 127 : v); if (!two) w(d, 'fine', 0); } turn(d, 'delayOn', 1); ok(); }
      else if (/rev|room|stage|hall|plate/.test(t) || key === 'reverb') { w(d, 'wet', fromUnit(e.level)); w(d, 'verb', /room/.test(t) ? 0 : /stage|plate/.test(t) ? (/soft/.test(t) ? 1 : 2) : /soft/.test(t) ? 3 : 4); turn(d, 'verbOn', 1); ok(); }
      else r.dropped.push(`Effect ${e.type || key}`);
    }
    if (num(c.voice?.octave) && Math.round(c.voice.octave)) r.dropped.push('Octave');
    if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('Mono and unison (always polyphonic)');
    if (c.filter) r.dropped.push('Filter (none on this organ)');
    if (c.amp?.env && (c.amp.env.attack > 0.05 || c.amp.env.sustain < 0.95)) r.dropped.push('Envelopes (none on this organ)');
    if (c.lfo?.length) r.dropped.push('LFOs');
    return { data: DATA.withName(d, c.name || 'Untitled'), report: tidy(r), choices: [] };
  }
  return { toCommon, fromCommon, category };
}
