// SV-2 sounds <-> the shared synth model (core/mainlib/common.js). An instrument is a program of the unit: it is named for other units, and
// chosen here by its name or by its kind. Between SV-2 sounds everything comes back from `extra`.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy } from './translate-helpers.js';
import * as P from './korg-sv2-params.js';

const by = P.by, read = (d, k) => by(k).get(d), write = (d, k, v) => { const p = by(k); p.set(d, clamp(v, p.min, p.max)); };
/** The setting `label` of the type a slot has now. */
const fx = (d, s, label) => P.SOUND_PARAMS.find((p) => p.slot === s && p.label === label && P.used(p, d)), val = (d, s, label) => { const p = fx(d, s, label); return p ? p.get(d) : null; };
const put = (d, s, label, v) => { const p = fx(d, s, label); if (p) p.set(d, clamp(v, p.min, p.max)); };
const share = (d, s, label) => { const p = fx(d, s, label); return p ? (p.get(d) - p.min) / (p.max - p.min) : undefined; };
const from = (d, s, label, u) => { const p = fx(d, s, label); if (p) p.set(d, clamp(p.min + u * (p.max - p.min), p.min, p.max)); };
const TYPES = { pre: ['compressor', 'overdrive', 'u-vibe', 'vibrato', 'tremolo', 'wah'], mod: ['chorus', 'chorus', 'phaser', 'phaser', 'flanger', 'rotary'], amb: ['room', 'plate', 'hall', 'spring', 'tape echo', 'stereo delay'] };
/** Names of other units -> an instrument here, the first that fits. */
const KINDS = [[/harpsi/, 'Harpsichord'], [/clav/, 'Clav AC'], [/wurl|reed e|reed p/, 'Wurly Line'], [/pianet/, 'Pianet N'], [/fm e|dx.?e|fm piano|digital e/, 'FM El. Piano 1'], [/rhodes|suitcase|tine|dyno|e\.? ?p(iano|\b)|electric p|\bep\b/, 'Mk I Suitcase'], [/electric grand|cp.?80/, 'Elect. Grand 80'], [/upright p|honky|tack/, 'German Upright'], [/pipe|church/, 'Pipe Organ'], [/organ|drawbar|b.?3/, 'Full Organ 2'],
  [/vib(es|ra)/, 'Vibraphone'], [/marimba/, 'Marimba'], [/xylo/, 'Xylophone'], [/glock|bell/, 'Glockenspiel'], [/celest/, 'Celesta'], [/choir|voice|vox|vocal/, 'Full Choir'], [/syn.*brass/, 'Synth Brass'], [/brass|horn|trump|tromb|sax/, 'Swing Horns'], [/string|violin|cello|viola|ensemble/, 'Real Strings'], [/harp\b/, 'Classic Harp'],
  [/(upright|acoustic|double) ?ba|contrab/, 'Upright Bass'], [/syn.*bass/, 'Bass Phat Saw'], [/bass/, 'JB Finger Bass'], [/nylon/, 'Nylon Guitar'], [/guitar|steel/, 'Acoustic Steel'], [/piano|grand/, 'Hamburg Grand'], [/pad|sweep|air/, 'Warm Pad'], [/^(super)?saw|lead/, 'Saw Solo'], [/^(square|pulse)/, 'Square Solo'], [/^(triangle|sine)/, 'Triangle Solo']];
const NAMES = new Map(P.GROUPS.flatMap(([, l]) => l.map(([v, n]) => [n.toLowerCase(), v])));
/** { program, exact } or null. */
export function instrumentFor(name) { const n = String(name ?? '').replace(/^(rom|sample):/, '').toLowerCase().trim(), own = NAMES.get(n); if (own !== undefined) return { program: own, exact: true }; const k = KINDS.find(([re]) => re.test(n)); return k ? { program: NAMES.get(k[1].toLowerCase()), exact: false } : null; }

export function soundToCommon(d) {
  const e = {}, t = (s) => P.typeOf(d, s), on = (k) => read(d, `${k}On`) === 1, rate = (s) => { const r = share(d, s, 'Speed'); return r === undefined ? {} : { rate: r }; };
  if (on('pre')) e.insert = { type: TYPES.pre[t(0)], level: 1, ...rate(0) }; if (on('amp')) e.distortion = { type: 'amp', level: share(d, 1, t(1) === 5 ? 'Amp Gain' : 'Pre Vol') };
  if (on('mod')) { const r = t(3) === 5; e[r ? 'rotary' : 'modulation'] = { type: TYPES.mod[t(3)], level: 1, ...(r ? { rate: val(d, 3, 'Speed') ? 1 : 0.2 } : rate(3)) }; }
  if (on('amb')) { const k = t(4), level = share(d, 4, 'Mix'); if (k < 4) e.reverb = { type: TYPES.amb[k], level, time: share(d, 4, 'Time') }; else e.delay = { type: TYPES.amb[k], level, ...(k === 4 ? { time: share(d, 4, 'Time') } : {}), feedback: share(d, 4, 'Feedback') }; }
  const osc = P.TRACKS.filter((x) => !read(d, `${x.key}Mute`)).map((x) => ({ wave: `rom:${P.instrumentName(read(d, `${x.key}Program`))}`, coarse: 12 * read(d, `${x.key}Octave`), fine: Math.round((read(d, `${x.key}Detune`) * 50) / 64), level: read(d, `${x.key}Volume`) / 127 }));
  return { model: COMMON_MODEL, kind: 'patch', name: P.nameOf(d), voice: { mode: 'poly', octave: 0 }, osc, amp: { level: 1, lfo1: 0, lfo2: 0, pan: 'off', env: { attack: 0, decay: 0.7, sustain: 0.3, release: 0.1 } },
    ...(on('eq') ? { tone: { bass: read(d, 'eqBass') / 36, treble: read(d, 'eqTreble') / 36 } } : {}), effects: e, extra: { family: P.FAMILY, model: 'SV-2', sound: toBase64(Uint8Array.from(d)) } };
}
export function soundFromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === P.FAMILY && c.extra.sound ? fromBase64(c.extra.sound) : null;
  if (mine?.length === P.SOUND) { r.mapped.push('every setting (the same model)'); return { data: P.withName(mine, c.name ?? P.nameOf(mine)), report: r }; }
  const d = P.withName(base?.length === P.SOUND ? base : P.initSound(), String(c?.name || 'Sound').slice(0, P.NAMED)), num = (v) => typeof v === 'number' && Number.isFinite(v); r.mapped.push('Name');
  const found = (c?.osc ?? []).filter((o) => o && (o.level ?? 1) > 0).map((o) => [o, instrumentFor(o.wave)]);
  const picks = found.filter(([, x]) => x).slice(0, 3); if (!picks.length) { const x = instrumentFor(c?.name); if (x) picks.push([{}, x]); }
  if (picks.length) P.TRACKS.forEach((t, i) => {
    const [o, x] = picks[i] ?? []; write(d, `${t.key}Mute`, x ? 0 : 1); if (!x) return; by(`${t.key}Program`).set(d, x.program); write(d, `${t.key}Volume`, 127 * (o.level ?? 1)); const semi = num(o.coarse) ? o.coarse : 0, oct = Math.round(semi / 12); write(d, `${t.key}Octave`, oct); write(d, `${t.key}Detune`, num(o.fine) ? (o.fine * 64) / 50 : 0);
    r[x.exact ? 'mapped' : 'approximated'].push(`${t.card}: ${P.instrumentName(x.program)}`); if (semi - 12 * oct) r.dropped.push(`${t.card}: the pitch in semitones`);
  }); else r.dropped.push('Instrument: no name that fits, the one here stays');
  if (found.length > picks.length) r.dropped.push('Oscillators and waves without a like instrument');
  for (const s of P.SLOTS) write(d, `${s.key}On`, 0);
  const use = (key, s, type) => { write(d, `${key}Type`, type); write(d, `${key}On`, 1); return s; };
  write(d, 'eqOn', 0); if (num(c?.tone?.bass) || num(c?.tone?.treble)) { write(d, 'eqOn', 1); write(d, 'eqBass', 36 * (c.tone.bass || 0)); write(d, 'eqMid', 0); write(d, 'eqTreble', 36 * (c.tone.treble || 0)); r.mapped.push('Bass and treble'); }
  const busy = {}, slot = (k, what) => { if (busy[k]) { r.dropped.push(`Effect ${what}: its place is taken`); return false; } busy[k] = true; return true; };
  for (const [k, e] of Object.entries(c?.effects || {})) {
    if (!e || (e.level ?? 0) <= 0) continue; const t = `${k} ${e.type || ''}`.toLowerCase(), what = e.type || k, level = Math.min(1, e.level ?? 1), speed = (s) => { if (num(e.rate)) from(d, s, 'Speed', e.rate); };
    if (/rotary|leslie/.test(t)) { if (slot('mod', what)) { use('mod', 3, 5); put(d, 3, 'Speed', num(e.rate) && e.rate > 0.5 ? 1 : 0); r.mapped.push('Rotary speaker'); } }
    else if (/wah|trem|u-vibe|univibe|compress|boost/.test(t)) { if (slot('pre', what)) { const type = /wah/.test(t) ? 5 : /trem/.test(t) ? 4 : /vibe/.test(t) ? 2 : /boost/.test(t) ? 1 : 0; use('pre', 0, type); if (type === 4 || type === 2) speed(0); r.approximated.push(`${what} as Pre FX`); } }
    else if (/dist|drive|fuzz|amp\b/.test(t)) { if (slot('amp', what)) { use('amp', 1, 1); from(d, 1, 'Pre Vol', level); write(d, 'cabOn', 1); r.approximated.push(`${what} as an amp model`); } }
    else if (/chor|ensemble|flang|phas/.test(t)) { if (slot('mod', what)) { use('mod', 3, /flang/.test(t) ? 4 : /phas/.test(t) ? 2 : 0); speed(3); r.approximated.push(`${what} as Modulation`); } }
    else if (/delay|echo/.test(t)) { if (slot('amb', what)) { use('amb', 4, 4); from(d, 4, 'Mix', level); if (num(e.time)) from(d, 4, 'Time', e.time); if (num(e.feedback)) from(d, 4, 'Feedback', e.feedback); r.approximated.push(`${what} as Tape Echo`); } }
    else if (/reverb|hall|room|plate|spring|church/.test(t)) { if (slot('amb', what)) { use('amb', 4, /room/.test(t) ? 0 : /plate/.test(t) ? 1 : /spring/.test(t) ? 3 : 2); from(d, 4, 'Mix', level); if (num(e.time)) from(d, 4, 'Time', e.time); r.mapped.push('Reverb'); } }
    else r.dropped.push(`Effect ${what}`);
  }
  if (c?.filter) r.dropped.push('Filter'); if (c?.amp?.env) r.dropped.push('Envelopes'); if (c?.lfo?.length) r.dropped.push('LFOs');
  return { data: d, report: tidy(r) };
}
