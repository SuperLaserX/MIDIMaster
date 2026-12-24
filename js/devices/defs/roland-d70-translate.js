// Roland D-70 tones, patches, performances and the rhythm setup <-> the shared synth model (core/mainlib/common.js).
//
// A tone plays one original tone (a ROM or card sound) through a filter and an amplifier with envelopes. A sound of another
// instrument becomes the original tone with the nearest name (an open choice). A patch holds four tones by number, a
// performance five patches by number: those numbers stay open, the levels, zones and effects are mapped.
import { readParam, writeParam } from '../../core/model/memmap.js';
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes, nearestName, featureChoice, effectKind, adsr } from './translate-helpers.js';
import * as U from './roland-d70-data.js';

export const D70_FAMILY = 'roland-d70';
const num = (v) => typeof v === 'number' && !Number.isNaN(v);
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const cut = (s) => [...String(s)].filter((x) => U.NAME_CHARS.includes(x)).slice(0, U.NAME).join('');
const by = (key) => Object.fromEntries(U.PARAMS[key].map((p) => [p.key, p]));
const T = by('tone'), P = by('patch'), F = by('performance'), R = by('rhythm');
const get = (M) => (d, k) => readParam(d, M[k]);
const put = (M) => (d, k, v) => { if (num(v)) writeParam(d, M[k], clamp(v, M[k].min, M[k].max)); };
const extra = (field, d) => ({ family: D70_FAMILY, [field]: toBase64(d), match: hashBytes(d) });
/** The bytes of another D-70, when `c` holds them. */
function exact(c, field, key, r) {
  if (c.extra?.family !== D70_FAMILY || !c.extra[field]) return null;
  const raw = fromBase64(c.extra[field]);
  if (raw.length !== U.SIZE[key]) return null;
  r.mapped.push('Every setting, exactly');
  return { data: U.clean(key, raw), report: r };
}

// ------------------------------------------------------------------ values
const LFO = ['triangle', 'sine', 'square', 'saw', 'sample-hold'], FILTER = ['lpf', 'hpf', 'bpf'];
const lfoTo = (w) => { const i = LFO.indexOf(w); return i >= 0 ? i : /saw|ramp/.test(w) ? 3 : /square|pulse/.test(w) ? 2 : /rand|s.?h|noise/.test(w) ? 4 : /sine/.test(w) ? 1 : 0; };
// pan 0-14 = 7> .. <7: the pointer shows the side the sound is on, 7> left (as on the U-220)
const panOf = (v) => (v - 7) / 7, panTo = (v) => (num(v) ? clamp(7 + 7 * v, 0, 14) : 7);
const listNumber = (p, i) => Number(p.options.find(([v]) => v === i)?.[1] ?? 0);
const nearest = (p, want) => p.options.reduce((b, o) => (Math.abs(Number(o[1]) - want) < Math.abs(Number(b[1]) - want) ? o : b))[0];
const mediaText = (m) => (m < 32 ? `U-${m + 1}` : m < 64 ? `D-${m - 31}` : `I-${m - 63}`);
const nameOf = (media, n) => U.originalName(media, n) ?? `${mediaText(media)} tone ${n + 1}`;
// the plain waves of other instruments among the internal original tones
const PLAIN = { saw: 'SYN.SAW 1', supersaw: 'SYN.SAW 2', square: 'SYN.SQUARE', pulse: 'SYN.PULSE1', triangle: 'SYN.TRI', sine: 'SYN.TRI', noise: 'WHITENOISE' };
const ORIGINAL_OPTIONS = U.ORIGINALS.map((n, i) => [i, n]);
/** Internal original tone i (0-118) as [media, number]. */
const internal = (i) => { const g = i >= U.GROUP_START[2] ? 2 : i >= U.GROUP_START[1] ? 1 : 0; return [64 + g, i - U.GROUP_START[g]]; };
/** The internal original tone for a wave or sound name: {value, exact}, or null. */
function originalFor(text) {
  const want = String(text ?? '').replace(/^(rom|sample):/, '');
  if (!want.trim()) return null;
  const same = U.ORIGINALS.findIndex((n) => norm(n) === norm(want));
  if (same >= 0) return { value: same, exact: true };
  if (PLAIN[want]) return { value: U.ORIGINALS.indexOf(PLAIN[want]), exact: want !== 'sine' && want !== 'supersaw' };
  const i = nearestName(want, U.ORIGINALS);
  return i >= 0 ? { value: i, exact: false } : null;
}
const envOf = (g, d, tag) => adsr(g(d, `${tag}T1`) / 127, (g(d, `${tag}T2`) + g(d, `${tag}T3`)) / 254, g(d, `${tag}L3`) / 127, g(d, `${tag}T4`) / 127);
function envTo(set, d, tag, e) {
  if (!e) return;
  set(d, `${tag}T1`, (e.attack ?? 0) * 127); set(d, `${tag}L1`, 127); set(d, `${tag}T2`, (e.decay ?? 0) * 127); set(d, `${tag}L2`, 64 + 63 * (e.sustain ?? 1));
  set(d, `${tag}T3`, (e.decay ?? 0) * 127); set(d, `${tag}L3`, (e.sustain ?? 1) * 127); set(d, `${tag}T4`, (e.release ?? 0.3) * 127);
}

// ------------------------------------------------------------------ tones
export function toneToCommon(d) {
  const g = get(T), type = g(d, 'filter');
  return {
    model: COMMON_MODEL, kind: 'patch', name: U.getName(d), voice: { mode: 'poly' },
    osc: [{ on: true, wave: `rom:${nameOf(d[T.media.offset], d[T.number.offset])}`, coarse: g(d, 'coarse'), fine: clamp(g(d, 'fine') * 50 / 64, -50, 50), level: 1 }], mix: { balance: 0 },
    pitch: { lfo1: g(d, 'lfoPitch') / 64, envDepth: clamp(listNumber(T.pD1, d[T.pD1.offset]), -12, 12) / 12, env: { attack: g(d, 'pT1') / 127, decay: g(d, 'pT2') / 127 }, target: 'osc1+2' },
    ...(type < 3 ? { filter: { type: FILTER[type], cutoff: g(d, 'cutoff') / 127, resonance: g(d, 'reso') / 127, keyTrack: listNumber(T.fKf, d[T.fKf.offset]) / 100, envDepth: g(d, 'fDepth') / 64, lfo1: g(d, 'lfoTvf') / 64, env: envOf(g, d, 'f') } } : {}),
    amp: { level: g(d, 'level') / 127, lfo1: g(d, 'lfoTva') / 64, pan: 'off', env: envOf(g, d, 'a') },
    lfo: [{ wave: LFO[g(d, 'lfoWave')] ?? 'triangle', rate: g(d, 'lfoRate') / 127, fade: g(d, 'lfoDelay') / 15 }],
    velocity: { on: true, depths: { Level: g(d, 'aSens') / 127, 'Filter envelope': g(d, 'fVelo') / 127 } },
    extra: extra('tone', d.slice(0, U.SIZE.tone)),
  };
}
export function toneFromCommon(c, base) {
  const r = emptyReport(), choices = [], own = exact(c, 'tone', 'tone', r);
  if (own) return own;
  let d = Uint8Array.from(base);
  const set = put(T), did = (what) => r.mapped.push(what);
  if (c.name) { d = U.withName(d, cut(c.name)); did('Name'); }
  const osc = (c.osc || []).filter((o) => o && o.on !== false), isRom = (o) => /^(rom|sample):/.test(o?.wave || ''), lead = osc.find(isRom) || osc[0];
  const pick = (isRom(lead) && originalFor(lead.wave)) || originalFor(lead?.wave) || originalFor(c.name) || { value: U.ORIGINALS.indexOf('STRINGS 1'), exact: false };
  const wanted = String(lead?.wave || c.name || 'sound').replace(/^(rom|sample):/, ''), [media, n] = internal(pick.value);
  d[T.media.offset] = media; d[T.number.offset] = n;
  if (pick.exact) did(`Original tone ${U.ORIGINALS[pick.value]}`);
  else {
    r.approximated.push(`${wanted} \u2192 ${U.ORIGINALS[pick.value]} (it plays its own original tones)`);
    choices.push(featureChoice('Original tone', 'osc-wave', lead?.wave ?? `rom:${wanted}`, ORIGINAL_OPTIONS, pick.value, { apply: (data, value, init) => { const [m, k] = value === null ? [init[T.media.offset], init[T.number.offset]] : internal(value); data[T.media.offset] = m; data[T.number.offset] = k; } }));
  }
  if (lead) { const coarse = (num(lead.coarse) ? lead.coarse : 0) + 12 * (c.voice?.octave || 0); set(d, 'coarse', coarse); set(d, 'fine', (lead.fine || 0) * 64 / 50); did('Tuning'); if (Math.abs(coarse) > 48) r.approximated.push(`Coarse ${coarse} \u2192 \u00b148`); }
  if (osc.length > 1) r.dropped.push('Further oscillators (a tone plays one original tone; a patch layers four tones)');
  const f = c.filter;
  if (f) {
    const t = FILTER.indexOf(f.type); set(d, 'filter', t >= 0 ? t : 0); set(d, 'cutoff', (f.cutoff ?? 1) * 127); set(d, 'reso', (f.resonance ?? 0) * 127);
    if (num(f.keyTrack)) d[T.fKf.offset] = nearest(T.fKf, f.keyTrack * 100);
    set(d, 'fDepth', (f.envDepth ?? 0) * 63); set(d, 'lfoTvf', (f.lfo1 ?? 0) * 63); envTo(set, d, 'f', f.env); did('Filter');
    if (t < 0 && f.type) r.approximated.push(`Filter ${f.type} \u2192 LPF`);
  } else d[T.filter.offset] = 3;
  if (num(c.amp?.level)) { set(d, 'level', c.amp.level * 127); did('Level'); }
  if (c.amp?.env) { envTo(set, d, 'a', c.amp.env); did('Amplifier envelope'); }
  set(d, 'lfoTva', (c.amp?.lfo1 ?? 0) * 63); set(d, 'lfoPitch', (c.pitch?.lfo1 ?? 0) * 63);
  if (c.pitch?.envDepth) { d[T.pD1.offset] = nearest(T.pD1, c.pitch.envDepth * 12); set(d, 'pT1', (c.pitch.env?.attack ?? 0) * 127); set(d, 'pT2', (c.pitch.env?.decay ?? 0) * 127); did('Pitch envelope'); }
  const lfo = c.lfo?.[0];
  if (lfo) { set(d, 'lfoWave', lfoTo(lfo.wave ?? 'triangle')); set(d, 'lfoRate', (lfo.rate ?? 0.4) * 127); set(d, 'lfoDelay', (lfo.fade ?? 0) * 15); did('LFO'); }
  if (c.lfo?.[1]) r.dropped.push('Second LFO');
  if (c.mix?.ring || c.mix?.crossMod || c.mix?.sync) r.dropped.push('Ring modulation, cross modulation, sync');
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push(`${c.voice.mode} (Key Assign belongs to the patch)`);
  if (c.voice?.portamento?.on) r.dropped.push('Portamento (it belongs to the patch)');
  if (c.arpeggio?.on) r.dropped.push('Arpeggio');
  if (Object.values(c.effects || {}).some((x) => x && (x.level ?? 1) > 0)) r.dropped.push('Effects (chorus and reverb belong to the performance)');
  return { data: U.clean('tone', d), report: tidy(r), choices };
}

// ------------------------------------------------------------------ patches: four tones by number
const MODES = ['layer', 'split', 'layer'];
export function patchToCommon(d) {
  const g = get(P);
  const part = (s) => ({ label: U.SLOTS[s], on: !!g(d, `t${s}_sw`), channel: 0, name: `Tone ${U.toneLabel(g(d, `t${s}_tone`))}`, program: { bank: 0, number: g(d, `t${s}_tone`) }, level: g(d, `t${s}_level`) / 127, pan: panOf(d[P[`t${s}_pan`].offset]), transpose: g(d, `t${s}_kshift`), fine: clamp(g(d, `t${s}_ftune`) * 50 / 64, -50, 50), low: g(d, `t${s}_lo`), high: g(d, `t${s}_hi`) });
  return { model: COMMON_MODEL, kind: 'performance', keyMode: MODES[g(d, 'keyMode')] ?? 'layer', splitPoint: g(d, 'split'), name: U.getName(d), parts: U.SLOTS.map((_, s) => part(s)), extra: extra('patch', d.slice(0, U.SIZE.patch)) };
}
export function patchFromCommon(c, base) {
  const r = emptyReport(), own = exact(c, 'patch', 'patch', r);
  if (own) return own;
  let d = Uint8Array.from(base);
  const set = put(P);
  if (c.name) { d = U.withName(d, cut(c.name)); r.mapped.push('Name'); }
  if (c.keyMode) { set(d, 'keyMode', c.keyMode === 'split' ? 1 : 0); if (num(c.splitPoint)) set(d, 'split', c.splitPoint); (['layer', 'split', 'dual', 'single'].includes(c.keyMode) ? r.mapped : r.approximated).push(['layer', 'split', 'dual', 'single'].includes(c.keyMode) ? 'Key mode' : `${c.keyMode} \u2192 Layer`); }
  const parts = (c.parts || []).filter((p) => p && !p.rhythm);
  parts.forEach((p, s) => {
    if (s > 3) { r.dropped.push(`Part ${s + 1} (a patch has four tones)`); return; }
    set(d, `t${s}_sw`, p.on === false ? 0 : 1); if (num(p.level)) set(d, `t${s}_level`, p.level * 127); d[P[`t${s}_pan`].offset] = panTo(p.pan);
    set(d, `t${s}_kshift`, p.transpose ?? 0); set(d, `t${s}_ftune`, (p.fine ?? 0) * 64 / 50); set(d, `t${s}_lo`, p.low ?? 0); set(d, `t${s}_hi`, p.high ?? 127);
    r.mapped.push(`${U.SLOTS[s]}: level, pan, tuning, key zone`); r.approximated.push(`${U.SLOTS[s]} ${p.name ?? ''}: choose its tone`.replace(' :', ':'));
  });
  if (parts.length) for (let s = parts.length; s < 4; s++) set(d, `t${s}_sw`, 0);
  if (c.effects && Object.values(c.effects).some((x) => x && (x.level ?? 1) > 0)) r.dropped.push('Effects (chorus and reverb belong to the performance)');
  return { data: U.clean('patch', d), report: tidy(r) };
}

// ------------------------------------------------------------------ performances: five patches by number, the rhythm part
const CHORUS = ['Chorus 1', 'Chorus 2', 'FB-Chorus', 'Flanger', 'Short Delay'], REVERB = ['Room 1', 'Room 2', 'Room 3', 'Hall 1', 'Hall 2', 'Gate Reverb', 'Delay', 'Cross Delay'];
export function performanceToCommon(d) {
  const g = get(F), rev = g(d, 'rvType');
  const part = (p) => ({ label: `Part ${p + 1}`, on: g(d, `p${p}_ch`) < 16 && g(d, `p${p}_level`) > 0, channel: g(d, `p${p}_ch`) & 15, name: `Patch ${U.patchLabel(g(d, `p${p}_patch`))}`, program: { bank: 0, number: g(d, `p${p}_patch`) }, level: g(d, `p${p}_level`) / 127, pan: 0, transpose: 0, fine: 0, low: g(d, `p${p}_lo`), high: g(d, `p${p}_hi`) });
  return {
    model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', name: U.getName(d),
    parts: [...U.PARTS.map(part), { label: 'Rhythm', rhythm: true, on: g(d, 'r_ch') < 16 && g(d, 'r_level') > 0, channel: g(d, 'r_ch') & 15, name: 'Rhythm setup', program: { bank: 0, number: 0 }, level: g(d, 'r_level') / 127, pan: 0, transpose: 0, fine: 0, low: g(d, 'r_lo'), high: g(d, 'r_hi') }],
    effects: {
      ...(g(d, 'chLevel') ? { chorus: { type: CHORUS[g(d, 'chType')], level: g(d, 'chLevel') / 31, rate: g(d, 'chRate') / 31, depth: g(d, 'chDepth') / 31, feedback: g(d, 'chFb') / 31 } } : {}),
      ...(g(d, 'rvLevel') ? { [rev > 5 ? 'delay' : 'reverb']: { type: REVERB[rev], level: g(d, 'rvLevel') / 31, time: g(d, 'rvTime') / 31, ...(rev > 5 ? { feedback: g(d, 'rvFb') / 31 } : {}) } } : {}),
    },
    extra: extra('performance', d.slice(0, U.SIZE.performance)),
  };
}
export function performanceFromCommon(c, base) {
  const r = emptyReport(), own = exact(c, 'performance', 'performance', r);
  if (own) return own;
  let d = Uint8Array.from(base);
  const set = put(F);
  if (c.name) { d = U.withName(d, cut(c.name)); r.mapped.push('Name'); }
  const parts = (c.parts || []).filter(Boolean), drum = parts.find((p) => p.rhythm), rest = parts.filter((p) => p !== drum);
  rest.forEach((p, k) => {
    if (k > 4) { r.dropped.push(`Part ${k + 1} (five parts and a rhythm part at most)`); return; }
    set(d, `p${k}_ch`, p.on === false ? 16 : num(p.channel) ? p.channel & 15 : undefined); if (num(p.level)) set(d, `p${k}_level`, p.level * 127); set(d, `p${k}_lo`, p.low ?? 0); set(d, `p${k}_hi`, p.high ?? 127);
    if (p.transpose || p.fine || p.pan) r.dropped.push(`Part ${k + 1} pan and transpose (they belong to the patch)`);
    r.mapped.push(`Part ${k + 1}: channel, level, key zone`); r.approximated.push(`Part ${k + 1} ${p.name ?? ''}: choose its patch`.replace(' :', ':'));
  });
  if (parts.length) { for (let k = rest.length; k < 5; k++) set(d, `p${k}_ch`, 16); if (drum) { set(d, 'r_ch', drum.on === false ? 16 : num(drum.channel) ? drum.channel & 15 : 9); if (num(drum.level)) set(d, 'r_level', drum.level * 127); r.mapped.push('Rhythm part: channel, level'); } else set(d, 'r_ch', 16); }
  const fx = c.effects ?? {}, chorus = fx.chorus ?? (['chorus', 'flanger', 'phaser'].includes(effectKind(fx.modulation?.type)) ? fx.modulation : null), rev = fx.reverb?.level > 0 ? fx.reverb : fx.delay?.level > 0 ? fx.delay : null;
  if (c.effects) { set(d, 'chLevel', chorus ? (chorus.level ?? 0.5) * 31 : 0); set(d, 'rvLevel', rev ? (rev.level ?? 0.5) * 31 : 0); }
  if (chorus) {
    const t = CHORUS.findIndex((x) => norm(x) === norm(chorus.type)), to = t >= 0 ? t : effectKind(chorus.type) === 'flanger' ? 3 : 0; set(d, 'chType', to);
    if (num(chorus.rate)) set(d, 'chRate', chorus.rate * 31); if (num(chorus.depth)) set(d, 'chDepth', chorus.depth * 31); if (num(chorus.feedback)) set(d, 'chFb', chorus.feedback * 31);
    (t >= 0 ? r.mapped : r.approximated).push(t >= 0 ? 'Chorus' : `${chorus.type ?? 'Chorus'} \u2192 ${CHORUS[to]}`);
  }
  if (rev) {
    const t = REVERB.findIndex((x) => norm(x) === norm(rev.type)), text = String(rev.type ?? ''), to = t >= 0 ? t : rev === fx.delay ? (/pan|cross|ping/i.test(text) ? 7 : 6) : /room|plate|booth/i.test(text) ? 1 : /gate/i.test(text) ? 5 : 3;
    set(d, 'rvType', to); if (num(rev.time)) set(d, 'rvTime', rev.time * 31); if (num(rev.feedback)) set(d, 'rvFb', rev.feedback * 31);
    (t >= 0 ? r.mapped : r.approximated).push(t >= 0 ? 'Reverb' : `${text || 'Reverb'} \u2192 ${REVERB[to]}`);
    if (rev === fx.reverb && fx.delay?.level > 0) r.dropped.push('Delay (one block is reverb or delay)');
  }
  for (const x of Object.keys(fx)) if (fx[x] && fx[x] !== chorus && fx[x] !== rev && x !== 'delay') r.dropped.push(`Effect: ${x}`);
  if (num(c.tempo)) r.dropped.push('Tempo');
  if (c.arpeggio?.on) r.dropped.push('Arpeggio');
  return { data: U.clean('performance', d), report: tidy(r) };
}

// ------------------------------------------------------------------ the rhythm setup: a sound for each key from E1 to G7
const keys = Array.from({ length: U.KEYS }, (_, k) => k);
export function rhythmToCommon(d) {
  const g = get(R);
  const notes = keys.filter((k) => g(d, `k${k}_level`) > 0).map((k) => {
    const f = (x) => g(d, `k${k}_${x}`), at = (x) => d[R[`k${k}_${x}`].offset], type = f('filter'), mute = at('mute');
    return {
      note: U.FIRST_KEY + k, wave: `rom:${nameOf(at('media'), at('number'))}`, source: at('source'), coarse: f('coarse'), fine: clamp(f('fine') * 50 / 64, -50, 50), level: f('level') / 127, pan: panOf(at('pan')),
      muteGroup: mute >= U.KEYS ? 0 : U.FIRST_KEY + mute, sustain: !f('env'), ...(type < 3 ? { filter: { type: FILTER[type], cutoff: f('cutoff') / 127, resonance: f('reso') / 127 } } : {}), env: envOf(g, d, `k${k}_a`),
    };
  });
  return { model: COMMON_MODEL, kind: 'rhythm', name: 'Rhythm setup', notes, extra: extra('rhythm', d.slice(0, U.SIZE.rhythm)) };
}
export function rhythmFromCommon(c, base) {
  const r = emptyReport(), own = exact(c, 'rhythm', 'rhythm', r);
  if (own) return own;
  const d = Uint8Array.from(base), set = put(R);
  for (const k of keys) set(d, `k${k}_level`, 0);
  let n = 0;
  for (const x of (c.notes || []).filter((y) => num(y?.note))) {
    const k = x.note - U.FIRST_KEY;
    if (k < 0 || k >= U.KEYS) { r.dropped.push(`Key ${x.note} (the rhythm setup has keys ${U.FIRST_KEY}-${U.FIRST_KEY + U.KEYS - 1})`); continue; }
    const s = (f, v) => set(d, `k${k}_${f}`, v), want = String(x.wave ?? '').replace(/^(rom|sample):/, ''), pick = originalFor(want);
    if (pick) { const [m, i] = internal(pick.value); d[R[`k${k}_media`].offset] = m; d[R[`k${k}_number`].offset] = i; if (!pick.exact) r.approximated.push(`${want} \u2192 ${U.ORIGINALS[pick.value]}`); } else r.approximated.push(`Key ${x.note}: choose its original tone`);
    if (num(x.source)) d[R[`k${k}_source`].offset] = clamp(x.source, 0, 127);
    if (num(x.coarse)) s('coarse', x.coarse); if (num(x.fine)) s('fine', x.fine * 64 / 50);
    s('level', num(x.level) ? Math.max(1, Math.round(x.level * 127)) : 127); d[R[`k${k}_pan`].offset] = panTo(x.pan);
    if (x.sustain !== undefined) s('env', x.sustain ? 0 : 1);
    if (x.filter) { const t = FILTER.indexOf(x.filter.type); s('filter', t >= 0 ? t : 0); s('cutoff', (x.filter.cutoff ?? 1) * 127); s('reso', (x.filter.resonance ?? 0) * 127); } else s('filter', 3);
    envTo(set, d, `k${k}_a`, x.env);
    if (x.muteGroup) { const other = (c.notes || []).find((y) => y !== x && y.muteGroup === x.muteGroup), to = (other ? other.note : x.muteGroup) - U.FIRST_KEY; if (to >= 0 && to < U.KEYS) d[R[`k${k}_mute`].offset] = to; if (other) r.approximated.push('Mute groups \u2192 each key cuts one other'); }
    n++;
  }
  r.mapped.push(`${n} drum key(s): tuning, level, pan, filter, envelope`);
  return { data: U.clean('rhythm', d), report: tidy(r) };
}
