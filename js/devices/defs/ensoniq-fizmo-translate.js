// Ensoniq Fizmo sounds and presets <-> the shared model (core/mainlib/common.js).
//
// A sound is two layers, each with its own wave, two filters, output, three envelopes and LFO: the layers that are on become the
// oscillators, the first of them gives the filter, the envelopes and the LFO. A preset is a performance of four parts, each with its
// whole sound. Between Fizmos every byte stays.
//
// Assumptions: times are taken as fractions of 0-99; a depth of 127 is full depth; 0 dB is full level.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, optionFeatures, placeFeatureReported, effectKind, nearestName, hashBytes, clamp } from './translate-helpers.js';
import { EFFECTS, REVERB } from './ensoniq-fizmo-fw.js';
import * as P from './ensoniq-fizmo-params.js';

const FAMILY = 'ensoniq-fizmo', FULL = 127, RESONANCE = 50;
const LFO_WAVE = ['triangle', 'sine', 'sine', 'triangle', 'sine', 'saw', 'square', 'saw', 'saw'];
const FX_FOR = { reverb: 'Hall Reverb', chorus: 'Stereo Chorus', delay: 'Multi-Tap DDL', flanger: 'Flanger Rev', phaser: 'Phaser Rev', rotary: 'RotarySpeaker', tremolo: 'Dist DDL Trem', distortion: 'Dist Chorus', overdrive: 'Guitar Amp', pitch: 'Pitch Detuner', pitchshift: 'Pitch Detuner', wah: 'Dist AutoWah', eq: 'Parametric EQ', compressor: 'EQ Comp Gate', vocoder: 'Codr' };
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const u = (v, max = FULL) => Math.max(0, Math.min(1, v / max));
const fromDb = (db) => Math.min(1, 10 ** (db / 20));
const toDb = (x) => (x <= 0 ? -72 : clamp(20 * Math.log10(x), -72, 14));
const PLAIN = [[/^SAWTOOTH$/i, 'saw'], [/^SQUARE WAVE$/i, 'square']];
const plain = (name) => PLAIN.find(([re]) => re.test(name.trim()))?.[1];

export function fizmoTranslator(params, soundParams, initSound) {
  const src = P.SOURCE, NAME = P.PROGRAM + P.NAME;
  const feats = optionFeatures('osc-wave', P.WAVE_LIST.map(([v]) => [v, P.waveName(v)]), FAMILY).map((f) => ({ ...f, id: plain(f.label) ?? f.id }));
  const saw = feats.find((f) => f.id === 'saw').value;
  const exact = (key, d) => ({ family: FAMILY, model: FAMILY, [key]: toBase64(d), match: hashBytes(d) });
  const keep = (c, key, d, r) => { if (c.extra?.family !== FAMILY || !c.extra[key]) return false; d.set(fromBase64(c.extra[key]).subarray(0, d.length)); r.mapped.push(`all ${d.length} bytes (the same model)`); return true; };

  function wave(id, l, r, choices) {
    const at = P.LAYER_AT + l * P.LAYER, what = `Layer ${l + 1} wave`, name = String(id).startsWith('rom:') ? id.slice(4) : null;
    const own = name && feats.find((f) => norm(f.label) === norm(name));
    if (own) { r.mapped.push(what); return own.value; }
    const near = name ? nearestName(name, feats.map((f) => f.label)) : -1;
    const list = near >= 0 ? feats.map((f, i) => (i === near ? { ...f, id: f.id ?? 'relative' } : f)) : feats;
    return placeFeatureReported(r, choices, what, 'osc-wave', id, list, near >= 0 ? list[near].id : 'saw', { apply: (d, v) => P.setWave(d, at, Number(v ?? saw)) }) ?? saw;
  }

  function toCommon(d) {
    const { get } = paramIO(soundParams), g = (l, k) => get(d, `l${l + 1}${k}`), on = [0, 1].filter((l) => g(l, 'on')), f = on[0] ?? 0;
    const env = (l, e) => { const v = (k) => g(l, `e${e}l${k}`), t = (k) => g(l, `e${e}t${k}`); return { attack: u(t(0), 99), decay: u(v(2) === v(4) ? t(1) : Math.min(99, t(1) + t(2) + t(3)), 99), sustain: u(v(4), Math.max(1, v(1), v(4))), release: u(t(4), 99) }; };
    const depth = (s, a, name) => (g(f, s) === src[name] ? g(f, a) / FULL : 0), nz = (o) => Object.fromEntries(Object.entries(o).filter(([, x]) => x)), type = g(f, 'filter');
    return {
      model: COMMON_MODEL, kind: 'patch', name: P.getText(d, NAME, P.NAME_LENGTH),
      voice: { mode: g(f, 'mono') ? 'mono' : 'poly', portamento: { on: !!g(f, 'glide'), time: u(g(f, 'glidetime')) } },
      osc: [0, 1].map((l) => ({ on: on.includes(l) && g(l, 'vol') > -72, wave: plain(P.waveName(g(l, 'wave'))) ?? `rom:${P.waveName(g(l, 'wave'))}`, coarse: g(l, 'semi'), fine: Math.trunc((g(l, 'fine') * 50) / 128), level: fromDb(g(l, 'vol')) })),
      pitch: { lfo1: u(g(f, 'pitchlfo')), envDepth: g(f, 'pitchenv') / FULL, env: { attack: env(f, 1).attack, decay: env(f, 1).decay }, target: 'osc1+2' },
      filter: { type: type === 5 ? 'bpf' : 'lpf', slope: [12, 18, 24, 24, 24, 12, 24][type], cutoff: type === 6 ? 1 : u(g(f, 'fc1')), resonance: type === 4 || type === 5 ? u(g(f, 'q1'), RESONANCE) : 0, keyTrack: g(f, 'fc1key') / 8, envDepth: u(g(f, 'fc1env')), lfo1: depth('fc1src', 'fc1amt', 'LFO'), env: env(f, 2) },
      amp: { level: Math.max(0, ...on.map((l) => fromDb(g(l, 'vol')))), lfo1: depth('ampsrc', 'ampamt', 'LFO'), pan: on.every((l) => Math.abs(g(l, 'pan')) < 2) ? 'off' : 'manual', env: env(f, 3) },
      lfo: [{ wave: LFO_WAVE[g(f, 'lfowave')] ?? 'triangle', rate: u(g(f, 'lforate'), 99), fade: u(g(f, 'lfodelay'), 99) }],
      velocity: { on: true, depths: nz({ cutoff: depth('fc1src', 'fc1amt', 'Velocity'), level: depth('ampsrc', 'ampamt', 'Velocity') || u(g(f, 'e3lev')) }) },
      extra: exact('sound', d),
    };
  }

  function fromCommon(c, base) {
    const d = Uint8Array.from(base), r = emptyReport(), choices = [];
    if (keep(c, 'sound', d, r)) return { data: d, report: tidy(r), choices };
    const { set } = paramIO(soundParams, r), sounding = (c.osc || []).filter((o) => o && o.on !== false), list = sounding.slice(0, P.LAYERS);
    if (sounding.length > P.LAYERS) r.dropped.push('Oscillators beyond two');
    if (!list.length) list.push({ wave: 'saw' });
    const s = (x, max = FULL) => clamp((x ?? 0) * max, -max, max), bal = c.mix?.balance ?? 0, ph = c.pitch || {}, f = c.filter || {}, a = c.amp || {}, lfo = c.lfo?.[0], v = c.voice || {};
    for (let l = 0; l < P.LAYERS; l++) set(d, `l${l + 1}on`, l < list.length ? 1 : 0);
    list.forEach((o, l) => {
      const p = (k, x, what) => set(d, `l${l + 1}${k}`, x, what);
      const env = (e, x) => {
        if (!x) return;
        const sus = clamp((x.sustain ?? 0) * FULL, 0, FULL);
        [FULL, sus, sus, sus].forEach((y, i) => p(`e${e}l${i + 1}`, y));
        [s(x.attack, 99), s(x.decay, 99), 0, 0, s(x.release ?? x.decay, 99)].forEach((t, i) => p(`e${e}t${i}`, Math.max(0, t)));
        p(`e${e}mode`, 0);
      };
      P.setWave(d, P.LAYER_AT + l * P.LAYER, Number(wave(o.wave || 'saw', l, r, choices)));
      let coarse = typeof o.coarse === 'number' ? Math.round(o.coarse) : 0;
      if (typeof o.coarse === 'string') { coarse = o.coarse === 'wide+' ? 24 : -24; r.approximated.push(`Oscillator ${l + 1} range ${o.coarse} → two octaves`); }
      if (Math.abs(coarse) > 63) r.approximated.push(`Oscillator ${l + 1} pitch beyond the range: clipped`);
      p('semi', clamp(coarse, -63, 63), 'Pitch'); p('fine', clamp(((o.fine ?? 0) * 128) / 50, -127, 127));
      p('vol', toDb((o.level ?? (l === 0 ? Math.min(1, 1 - bal) : Math.min(1, 1 + bal))) * (a.level ?? 1)), 'Levels');
      for (const [sk, ak] of [['pitchsrc', 'pitchamt'], ['fc1src', 'fc1amt'], ['fc2src', 'fc2amt'], ['ampsrc', 'ampamt'], ['lforsrc', 'lforamt'], ['lfodsrc', 'lfodamt']]) { p(sk, 0); p(ak, 0); }
      p('pitchlfo', Math.abs(s(ph.lfo1)), ph.lfo1 ? 'Pitch LFO' : undefined); p('pitchenv', s(ph.envDepth), ph.envDepth ? 'Pitch envelope (ENV1)' : undefined);
      if (ph.envDepth) env(1, { ...ph.env, sustain: 0 });
      if (c.filter) {
        const band = f.type === 'bpf', q = band || (f.resonance ?? 0) > 0.02, steep = q || (f.slope ?? 24) >= 24;
        p('filter', band ? 5 : q ? 4 : steep ? 2 : f.slope >= 18 ? 1 : 0); p('link', steep ? 1 : 0);
        p('fc1', Math.max(0, s(f.cutoff ?? 1)), 'Filter cutoff'); p('q1', clamp((f.resonance ?? 0) * RESONANCE, 0, RESONANCE), q ? 'Resonance' : undefined); p('fc1env', Math.max(0, s(f.envDepth)), 'Filter envelope (ENV2)'); p('fc1key', clamp((f.keyTrack ?? 0) * 8, -16, 16), 'Filter keyboard tracking');
        for (const k of ['', 'env', 'key']) p(`fc2${k}`, steep ? valueOf(d, soundParams, `l${l + 1}fc1${k}`) : 0);
        const by = f.lfo1 ? ['LFO', f.lfo1, 'Filter LFO'] : c.velocity?.depths?.cutoff ? ['Velocity', c.velocity.depths.cutoff, 'Velocity to the filter'] : null;
        if (by) for (const k of steep ? [1, 2] : [1]) { p(`fc${k}src`, src[by[0]]); p(`fc${k}amt`, s(by[1]), by[2]); }
      }
      env(2, f.env); env(3, a.env);
      if (c.velocity?.depths?.level) p('e3lev', s(Math.abs(c.velocity.depths.level)), 'Velocity to the level');
      if (a.lfo1) { p('ampsrc', src.LFO); p('ampamt', s(a.lfo1), 'Amp LFO'); }
      if (lfo) {
        if (lfo.wave) p('lfowave', l ? { triangle: 0, sine: 2, saw: 5, square: 6 }[lfo.wave] ?? 0 : placeFeatureReported(r, choices, 'LFO wave', 'lfo-wave', lfo.wave, P.LFO_WAVES.map((label, value) => ({ value, label, id: [0, 2, 5, 6].includes(value) ? LFO_WAVE[value] : null })), 'triangle', { param: 'l1lfowave' }));
        if (lfo.rate !== undefined) p('lforate', s(lfo.rate, 99), 'LFO rate');
        p('lfodelay', s(lfo.fade, 99)); p('lfosync', 0); p('lfodepth', FULL);
      }
      if (v.mode) p('mono', v.mode === 'poly' ? 0 : 1);
      if (v.portamento) { p('glide', v.portamento.on ? 1 : 0); p('glidetime', s(v.portamento.time), 'Glide time'); }
    });
    if (v.mode) { r.mapped.push('Voice mode'); if (v.mode === 'unison') r.approximated.push('Unison → Mono'); }
    if (f.type && f.type !== 'lpf' && f.type !== 'bpf') r.approximated.push(`Filter ${f.type} → low pass`);
    if (f.lfo2 || ph.lfo2 || a.lfo2 || (c.lfo || []).length > 1) r.dropped.push('LFO 2');
    if (c.osc?.some((o) => o?.sync)) r.dropped.push('Oscillator sync');
    if (c.osc?.some((o) => o?.pulseWidth !== undefined || o?.pwmDepth)) r.dropped.push('Pulse width');
    if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring / cross modulation');
    if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
    if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
    if (Object.keys(c.effects || {}).length) r.dropped.push('Effects (they belong to the preset)');
    if (c.name) P.putText(d, NAME, clean(c.name));
    return { data: d, report: tidy(r), choices };
  }
  const clean = (t) => String(t).replace(/[^ -~]/g, '').slice(0, P.NAME_LENGTH);

  // ---------------------------------------------------------------- presets
  function presetToCommon(d) {
    const { get } = paramIO(params), e = P.insertOf(d), out = {};
    const parts = [0, 1, 2, 3].map((n) => {
      const g = (k) => get(d, `p${n + 1}${k}`), sound = d.slice(P.soundAt(n), P.soundAt(n) + P.SOUND_SIZE), own = g('mode') === 3;
      return { label: `Sound ${n + 1}`, on: !!g('on') && g('mode') !== 0, name: P.getText(sound, NAME, P.NAME_LENGTH), channel: null, low: own ? g('low') : 0, high: own ? g('high') : 127, patch: toCommon(sound) };
    });
    if (e >= 0) { const type = EFFECTS[e][0], kind = effectKind(type); out[/^(Hall|Large|Small|NonLin|Gated)/.test(type) ? 'reverb' : kind === 'delay' || /DDL/.test(type) ? 'delay' : 'modulation'] = { type, level: u(get(d, 'inmix')) }; }
    out.reverb ??= { type: P.ownReverb(d) ? 'Global Reverb' : REVERB[1][d[P.FX.revVariation]] ?? 'Global Reverb', level: u(P.ownInsert(d) ? get(d, 'inrev') : 40) };
    const { model, kind, ...first } = (parts.find((p) => p.on) ?? parts[0]).patch; // an instrument without parts plays the first sound
    void model; void kind;
    return { ...first, model: COMMON_MODEL, kind: 'performance', keyMode: parts.some((p) => p.on && p.high - p.low < 127) ? 'split' : 'layer', name: P.getText(d, P.NAME, P.NAME_LENGTH), tempo: get(d, 'atempo'), parts, effects: out, extra: exact('preset', d) };
  }
  function presetFromCommon(c, base) {
    const d = Uint8Array.from(base), r = emptyReport(), choices = [];
    if (keep(c, 'preset', d, r)) return { data: d, report: tidy(r), choices };
    const { set } = paramIO(params, r), put = (n, x) => {
      const got = fromCommon(x, initSound());
      d.set(got.data, P.soundAt(n));
      for (const k of ['mapped', 'approximated', 'dropped']) r[k].push(...got.report[k].filter((t) => !/^Effects/.test(t)).map((t) => (parts.length ? `Sound ${n + 1}: ${t}` : t)));
      choices.push(...got.choices.map((q) => ({ ...q, what: parts.length ? `Sound ${n + 1}: ${q.what}` : q.what, ...(q.param ? { param: `s${n + 1}${q.param}` } : {}), ...(q.apply ? { apply: (data, v) => q.apply(data.subarray(P.soundAt(n), P.soundAt(n) + P.SOUND_SIZE), v) } : {}) })));
    };
    const all = (c.parts || []).filter((p) => p && p.on !== false), withSound = all.filter((p) => p.patch), parts = withSound.slice(0, 4);
    if (withSound.length > 4) r.dropped.push(`${withSound.length - 4} parts beyond four`);
    if (all.length > withSound.length) r.dropped.push('Parts that name a sound of the other instrument');
    if (parts.length) parts.forEach((p, n) => put(n, p.patch)); else put(0, c);
    for (let n = 0; n < 4; n++) {
      const p = parts[n], own = p && ((p.low ?? 0) > 0 || (p.high ?? 127) < 127), used = p || (!parts.length && n === 0);
      set(d, `p${n + 1}on`, used ? 1 : 0); set(d, `p${n + 1}mode`, own ? 3 : 1); set(d, `p${n + 1}low`, own ? p.low ?? 0 : 0); set(d, `p${n + 1}high`, own ? p.high ?? 127 : 127); set(d, `p${n + 1}layers`, 3);
    }
    if (parts.length) r.mapped.push('Sounds and key ranges');
    if (typeof c.tempo === 'number') set(d, 'atempo', clamp(c.tempo, 25, 320), 'Tempo');
    if (c.name) P.putText(d, P.NAME, clean(c.name));
    const list = Object.entries(c.effects || {}).filter(([, e]) => e && (e.level ?? 1) > 0 && e.on !== false).map(([k, e]) => [k === 'reverb' ? 'reverb' : effectKind(e.type) || (k === 'delay' ? 'delay' : k), e]);
    const lead = list.find(([k]) => k !== 'reverb' && FX_FOR[k]) ?? list.find(([k]) => k === 'reverb'), reverb = list.find((x) => x[0] === 'reverb' && x !== lead);
    for (const x of list) if (x !== lead && x !== reverb) r.dropped.push(`Effect ${x[1].type || x[0]}`);
    if (lead) {
      const e = EFFECTS.findIndex((x) => x[0] === FX_FOR[lead[0]]);
      P.setInsert(d, e); set(d, 'inmix', (lead[1].level ?? 0.5) * FULL);
      r.approximated.push(`Effect ${lead[1].type || lead[0]} → ${EFFECTS[e][0]}`);
      if (reverb) { P.setVariation(d, -1); set(d, 'inrev', (reverb[1].level ?? 0.4) * 0.8 * FULL); r.approximated.push(`Effect ${reverb[1].type || 'reverb'} → the reverb`); }
    } else set(d, 'inmix', 0);
    return { data: d, report: tidy(r), choices };
  }
  return { toCommon, fromCommon, presetToCommon, presetFromCommon };
}
const valueOf = (d, list, key) => paramIO(list).get(d, key);
