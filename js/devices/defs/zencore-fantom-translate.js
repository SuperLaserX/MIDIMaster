// Scenes, SuperNATURAL tones and organ tones of the Fantom family <-> the shared synth model (core/mainlib/common.js).
// The ZEN-Core tones, kits and analog models have their own: zencore-translate.js, zencore-synth-translate.js.
//
//   zoneSceneTranslator({ L, id, zones, toneOf })    toneOf(d, i) -> { name, kit } of a zone; key: (name) -> the model's own
//     name of a setting, kit: the only zone that plays drum kits (JUNO-D)
//   namedToneTranslator({ L, id, kind, names, get, set })   a tone that is one sampled instrument
//   organTranslator({ L, id })                       nine drawbars, percussion, vibrato, rotary
//   vpianoTranslator({ L, id, names })               one modelled piano; names: [[original preset, name], ...]
// The exact bytes travel in `extra`, so the same model restores them.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { nameOf, setName } from './zencore-layout.js';
import { clamp, tidy, nearestName, hashBytes, effectKind } from './translate-helpers.js';

const num = Number.isFinite;
const at64 = (v) => clamp((v - 64) / 63, -1, 1);
const access = (L) => ({
  g: (d, k) => readParam(d, { ...L.p(k), dynamic: undefined }),
  put: (d, k, v) => writeParam(d, { ...L.p(k), options: undefined, dynamic: undefined }, v),
});
function restore(c, base, family, r, what) {
  if (c?.extra?.family !== family || !c.extra.data) return null;
  const b = fromBase64(c.extra.data);
  if (b.length !== base.length) return null;
  r.mapped.push(`the whole ${what} (same model)`);
  return { data: Uint8Array.from(b), report: r, choices: [] };
}

export function zoneSceneTranslator({ L, id, zones, toneOf, key = (k) => k, kit = null }) {
  const family = `${id}-scene`;
  const direct = access(L);
  const own = (k) => { const m = /^([zk]\d+_)(.*)$/.exec(k); return m ? m[1] + key(m[2]) : k; };
  const g = (d, k) => direct.g(d, own(k));
  const put = (d, k, v) => direct.put(d, own(k), v);
  const keys = Array.from({ length: zones }, (_, i) => ({ z: `z${i + 1}_`, k: `k${i + 1}_`, name: `Zone ${i + 1}` }));
  const RANGES = [['low', 'keyboard_control_range_lower'], ['high', 'keyboard_control_range_upper'], ['velLow', 'velocity_control_range_lower'], ['velHigh', 'velocity_control_range_upper']];
  function toCommon(d) {
    return {
      model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', tempo: g(d, 'scene_tempo') / 100,
      parts: keys.map(({ z, k }, i) => {
        const t = toneOf(d, i);
        return {
          on: !!g(d, `${z}zone_receive_switch`) && !g(d, `${z}mute_switch`), channel: g(d, `${z}receive_channel`) - 1, program: { bank: g(d, `${z}tone_bank`), number: g(d, `${z}tone`) }, name: t.name,
          level: g(d, `${z}zone_level`) / 127, pan: at64(g(d, `${z}zone_pan`)), transpose: g(d, `${z}zone_coarse_tune`) + 12 * g(d, `${z}zone_octave_shift`), fine: g(d, `${z}zone_fine_tune`),
          ...Object.fromEntries(RANGES.map(([a, b]) => [a, g(d, k + b)])), rhythm: t.kit,
        };
      }),
      effects: Object.fromEntries([['chorus', 'cho_', 'Chorus'], ['reverb', 'rev_', 'Hall']].filter(([, p]) => g(d, `${p}switch`) && g(d, `${p}type`)).map(([k, p, type]) => [k, { type, level: g(d, `${p}level`) / 127 }])),
      extra: { family, model: id, data: toBase64(d), match: hashBytes(d.subarray(16)) },
    };
  }
  function fromCommon(c, base) {
    const r = emptyReport();
    const all = restore(c, base, family, r, 'scene');
    if (all) return all;
    const d = Uint8Array.from(base);
    const set = (k, v, what) => { put(d, k, v); if (what) r.mapped.push(what); };
    let list = (c.parts || []).filter(Boolean);
    if (kit !== null) { // one zone has the drums, the others cannot
      const drums = list.filter((p) => p.rhythm); const others = list.filter((p) => !p.rhythm);
      if (drums.length > 1) r.dropped.push(`${drums.length - 1} more drum part(s): one part plays drums`);
      if (others.length > kit) r.dropped.push(`${others.length - kit} part(s) beyond the ${kit} tone parts`);
      list = [...Array.from({ length: kit }, (_, i) => others[i]), drums[0]];
    }
    if (list.length > zones) r.dropped.push(`${list.length - zones} part(s) beyond the ${zones} zones`);
    const together = c.keyMode && c.keyMode !== 'multi';
    keys.forEach(({ z, k, name }, i) => {
      const p = list[i];
      set(`${z}zone_receive_switch`, p && p.on !== false ? 1 : 0, p ? name : undefined);
      set(`${k}keyboard_switch`, p && (together || i === 0) ? 1 : 0);
      if (!p) return;
      if (num(p.channel)) set(`${z}receive_channel`, (p.channel & 15) + 1, `${name} channel`);
      if (num(p.level)) set(`${z}zone_level`, p.level * 127, `${name} level`);
      if (num(p.pan)) set(`${z}zone_pan`, 64 + p.pan * 63);
      if (num(p.transpose)) { set(`${z}zone_octave_shift`, 0); set(`${z}zone_coarse_tune`, p.transpose, `${name} transpose`); }
      if (num(p.fine)) set(`${z}zone_fine_tune`, p.fine);
      for (const [a, b] of RANGES) if (num(p[a])) set(k + b, p[a]);
    });
    if (num(c.tempo)) set('scene_tempo', c.tempo * 100, 'Tempo');
    if (list.some(Boolean)) r.approximated.push('Tones left to choose: another instrument\'s program numbers do not apply here');
    if (c.arpeggio?.on) r.dropped.push('Arpeggio');
    if (c.effects?.delay?.level > 0) r.dropped.push('Delay');
    for (const [k, p] of [['chorus', 'cho_'], ['reverb', 'rev_']]) if (c.effects?.[k]?.level > 0) { set(`${p}switch`, 1); set(`${p}level`, c.effects[k].level * 127, `${k[0].toUpperCase()}${k.slice(1)} level`); }
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}

export function vpianoTranslator({ L, id, names }) {
  const family = `${id}-vpiano`; const { g, put } = access(L);
  const preset = (d) => names.find(([n]) => n === g(d, 'c_original_preset_number'))?.[1];
  const toCommon = (d) => ({
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d), voice: { mode: 'poly', octave: 0 }, osc: [{ wave: `rom:Piano ${preset(d) ?? nameOf(d)}`, coarse: 0, fine: 0, level: 1 }], amp: { level: g(d, 'c_level') / 127 },
    extra: { family, model: id, data: toBase64(d), match: hashBytes(d.subarray(16)) },
  });
  function fromCommon(c, base) {
    const r = emptyReport(); const all = restore(c, base, family, r, 'V-Piano tone');
    if (all) return all;
    const d = Uint8Array.from(base); const wanted = String(c.osc?.[0]?.wave ?? c.name ?? '').replace(/^rom:(Piano )?/, '');
    const i = names.findIndex(([, n]) => n.toLowerCase() === wanted.toLowerCase());
    if (i >= 0) { put(d, 'c_original_preset_number', names[i][0]); r.mapped.push('Original preset'); } else r.approximated.push(`${wanted || 'Sound'}: played by the piano that is set here`);
    if (num(c.amp?.level)) { put(d, 'c_level', c.amp.level * 127); r.mapped.push('Level'); }
    if (c.filter) r.dropped.push('Filter');
    if (c.amp?.env) r.dropped.push('Envelope');
    if (Object.values(c.effects ?? {}).some((e) => e?.level > 0)) r.dropped.push('Effects: set the tone\'s MFX');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}

/** names: the instruments, get(d) -> the one in use, set(d, i); without them the tone's own name stands for the sound. */
export function namedToneTranslator({ L, id, kind, what, names = null, get = null, set = null }) {
  const family = `${id}-${kind}`;
  const { g, put } = access(L);
  const toCommon = (d) => ({
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d), voice: { mode: g(d, 'c_mono_poly') ? 'poly' : 'mono', octave: g(d, 'c_octave_shift') },
    osc: [{ wave: `rom:${names?.[get(d)] ?? nameOf(d)}`, coarse: g(d, 'c_coarse_tune'), fine: g(d, 'c_fine_tune'), level: 1 }], amp: { level: g(d, 'c_level') / 127 },
    extra: { family, model: id, data: toBase64(d), match: hashBytes(d.subarray(16)) },
  });
  function fromCommon(c, base) {
    const r = emptyReport();
    const all = restore(c, base, family, r, what);
    if (all) return all;
    const d = Uint8Array.from(base);
    const wanted = /^rom:(.*)$/.exec(String(c.osc?.[0]?.wave ?? ''))?.[1] ?? '';
    const i = names ? [wanted, c.name].filter(Boolean).map((n) => nearestName(n, names)).find((n) => n >= 0) ?? -1 : -1;
    if (i >= 0) { set(d, i); (names[i] === wanted ? r.mapped : r.approximated).push(names[i] === wanted ? 'Instrument' : `${wanted || c.name} → ${names[i]}`); }
    else r.dropped.push(`The oscillators: a ${what} plays one instrument, choose it first`);
    if (c.voice?.mode) { put(d, 'c_mono_poly', /mono|legato/.test(c.voice.mode) ? 0 : 1); r.mapped.push('Mono/Poly'); }
    if (num(c.voice?.octave)) put(d, 'c_octave_shift', c.voice.octave);
    for (const [k, p] of [['coarse', 'c_coarse_tune'], ['fine', 'c_fine_tune']]) if (num(c.osc?.[0]?.[k])) put(d, p, c.osc[0][k]);
    if (num(c.amp?.level)) { put(d, 'c_level', c.amp.level * 127); r.mapped.push('Level'); }
    if (c.filter || c.amp?.env) r.dropped.push('Filter and envelopes: the tone has offsets only');
    if (Object.values(c.effects ?? {}).some((e) => e?.level > 0)) r.dropped.push('Effects: set the tone\'s MFX');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}

const SEMIS = [-12, 7, 0, 12, 19, 24, 28, 31, 36];
export function organTranslator({ L, id, bars, kind = 'organ' }) {
  const family = `${id}-${kind}`;
  const { g, put } = access(L);
  function toCommon(d) {
    const vib = g(d, 'c_vibrato_chorus_type');
    return {
      model: COMMON_MODEL, kind: 'patch', name: nameOf(d), voice: { mode: 'poly' },
      osc: bars.map((k, i) => ({ on: g(d, k) > 0, wave: 'sine', coarse: SEMIS[i], fine: 0, level: g(d, k) / 8 })), amp: { level: g(d, 'c_tone_level') / 127 },
      effects: {
        ...(g(d, 'c_vibrato_chorus_switch') ? { modulation: { type: vib % 2 ? 'chorus' : 'vibrato', rate: 0.5, level: ((vib >> 1) + 1) / 3 } } : {}),
        ...(g(d, 'od_switch') ? { distortion: { type: 'overdrive', level: 0.5 } } : {}),
        ...(g(d, 'rot_switch') ? { rotary: { type: 'rotary', level: 1, rate: g(d, 'rot_p1') ? 1 : 0.2 } } : {}),
      },
      extra: { family, model: id, data: toBase64(d), match: hashBytes(d.subarray(16)) },
    };
  }
  function fromCommon(c, base) {
    const r = emptyReport();
    const all = restore(c, base, family, r, 'organ tone');
    if (all) return all;
    const d = Uint8Array.from(base);
    if (c.name) setName(d, c.name);
    const osc = (c.osc ?? []).filter((o) => o && o.on !== false && (o.level ?? 1) > 0);
    const sines = osc.filter((o) => o.wave === 'sine');
    const v = Array(9).fill(0);
    let far = sines.length < 2;
    for (const o of sines) {
      const semi = num(o.coarse) ? o.coarse : 0;
      const [off, n] = SEMIS.map((s, i) => [Math.abs(s - semi), i]).sort((a, b) => a[0] - b[0])[0];
      if (off) far = true;
      v[n] = Math.max(v[n], clamp(Math.round(8 * (o.level ?? 1)), 0, 8));
    }
    if (sines.length < 2) v.fill(8, 0, 3);
    bars.forEach((k, i) => put(d, k, v[i]));
    put(d, 'm_percussion_switch', 0);
    (far ? r.approximated : r.mapped).push(far ? 'Oscillators > drawbars (sine tones at fixed pitches)' : 'Drawbars');
    if (osc.length > sines.length && sines.length > 1) r.dropped.push(`${osc.length - sines.length} oscillator(s) that are not sine tones`);
    if (num(c.amp?.level)) { put(d, 'c_tone_level', c.amp.level * 127); r.mapped.push('Level'); }
    const on = { c_vibrato_chorus_switch: 0, od_switch: 0, rot_switch: 0 };
    for (const [k, e] of Object.entries(c.effects ?? {})) {
      if (!e || !((e.level ?? 0) > 0)) continue;
      const t = String(e.type || k);
      const what = k === 'rotary' ? k : /vibr/i.test(t) ? 'vibrato' : effectKind(t) || effectKind(k);
      if (what === 'rotary') { on.rot_switch = 1; put(d, 'rot_p1', num(e.rate) && e.rate > 0.5 ? 1 : 0); r.mapped.push('Rotary'); }
      else if (what === 'overdrive' || what === 'distortion') { on.od_switch = 1; r.approximated.push('Overdrive: only on or off'); }
      else if (what === 'vibrato' || what === 'chorus') { on.c_vibrato_chorus_switch = 1; put(d, 'c_vibrato_chorus_type', 2 * clamp(Math.round(3 * e.level) - 1, 0, 2) + (what === 'chorus' ? 1 : 0)); r.approximated.push('Vibrato and chorus'); }
      else r.dropped.push(`Effect ${t}`);
    }
    for (const [k, x] of Object.entries(on)) put(d, k, x);
    if (c.filter) r.dropped.push('Filter');
    if (c.lfo?.length) r.dropped.push('LFOs');
    return { data: d, report: tidy(r) };
  }
  return { toCommon, fromCommon };
}
