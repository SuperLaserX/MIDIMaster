// WSA1 sounds to and from the common sound format. A tone is a driver waveform with its own filter and envelopes; the common
// format has one filter and one amplifier, so those of the first tone that is on are used. A kit is a list of names by key.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, nearestName, adsr, hashBytes, clamp, paramIO } from './translate-helpers.js';
import * as D from './technics-wsa1-data.js';
import * as P from './technics-wsa1-params.js';
import * as I from './technics-wsa1-init.js';

const FAMILY = 'technics-wsa1', num = Number.isFinite, bare = (n) => n.replace(/^[A-Z]:/, '');
const WAVES = D.WAVES.map(([v, n]) => [v, bare(n)]), WAVE_NAME = new Map(WAVES), NAMES = WAVES.map(([, n]) => n);
/** Synth waveforms of the common format, and the drivers that stand for them. */
const SYNTH = { saw: 'Sawtooth Wave', square: 'Square Wave', sine: 'Sine Wave', triangle: 'Triangle Wave', noise: 'White Noise' };
const synthOf = (name) => Object.keys(SYNTH).find((k) => SYNTH[k] === name) ?? null;
const waveFor = (name) => WAVES.find(([, n]) => n === name);
const LFO_WAVES = ['sine', 'triangle', 'square', 'saw'], TYPES = [null, 'lpf', 'hpf', 'lpf', 'hpf', 'bpf'], SLOPES = [12, 12, 12, 24, 24, 12];
const EFFECT_OF = (type) => (type >= 20 && type <= 27 ? 'reverb' : [9, 10, 11, 55, 65].includes(type) ? 'delay' : 'modulation');

export function toCommon(d) {
  const { get } = paramIO(P.SOUND), g = (k) => get(d, k), on = [0, 1, 2, 3].filter((t) => g(`tone${t + 1}On`)), osc = [];
  for (const t of on) {
    const k = `t${t + 1}`, o = 541 + 43 * t, name = WAVE_NAME.get((d[o + 3] << 8) | d[o + 4]) ?? 'Waveform', synth = synthOf(name);
    osc.push({ wave: synth ?? `rom:${name}`, coarse: g(`${k}Shift`), fine: Math.round((g(`${k}Detune`) * 50) / 128), level: g(`${k}Level`) / 127 });
  }
  const t = on[0] ?? 0, k = `t${t + 1}`, mode = g(`${k}FMode`), u = (key, max = 100) => g(key) / max, link = (key) => g(key), lfoAt = (kind, key) => { const v = link(key); if (!v) return null; const n = (v >> 2) + 1; return { n, sign: v & 1 ? -1 : 1, depth: g(`${kind}Lfo${n}Depth`) / 127, rate: g(`${kind}Lfo${n}Speed`) / 127, fade: g(`${kind}Lfo${n}Delay`) / 30, wave: LFO_WAVES[g(`${kind}Lfo${n}Wave`)] }; };
  const pitch = lfoAt('pitch', `${k}PitchLfo`), amp = lfoAt('amp', `${k}AmpLfo`), filter = lfoAt('filter', `${k}FilterLfo`);
  const eff = [['eff1', 140, 136], ['rev', 186, 137]].flatMap(([key, at, send]) => { const f = D.FX[d[at]]; return f && d[send] ? [[EFFECT_OF(d[at]), { type: f[0], level: Math.min(1, d[send] / 127) }]] : []; });
  return {
    model: COMMON_MODEL, kind: 'patch', name: D.nameOf(d), voice: { mode: 'poly', octave: g('octave') - 8 }, osc,
    ...(pitch ? { pitch: { lfo1: pitch.sign * pitch.depth } } : {}),
    ...(TYPES[mode] ? { filter: { type: TYPES[mode], slope: SLOPES[mode], cutoff: u(`${k}Cutoff`, 127), resonance: g(`${k}Reso`) / 5, envDepth: g(`${k}FTotal`) / 50, ...(filter ? { lfo2: filter.sign * filter.depth } : {}), env: adsr(u(`${k}FA`), u(`${k}FD1`), clamp(50 + g(`${k}FS1`), 0, 100) / 100, u(`${k}FR`)) } } : {}),
    amp: { level: 1, pan: 'off', ...(amp ? { lfo1: amp.sign * amp.depth } : {}), env: adsr(u(`${k}AA`), u(`${k}AD1`), u(`${k}AS2`), u(`${k}AR`)) },
    lfo: [pitch, filter].map((l) => (l ? { wave: l.wave, rate: l.rate, fade: l.fade } : { wave: 'sine', rate: 0.5 })),
    ...(eff.length ? { effects: Object.fromEntries(eff) } : {}), velocity: { on: true, depths: { level: g(`${k}Touch`) / 50 } },
    extra: { family: FAMILY, model: FAMILY, sound: toBase64(d), match: hashBytes(d.subarray(16)) },
  };
}

export function fromCommon(c, base) {
  const r = emptyReport(), mine = c.extra?.family === FAMILY && c.extra.sound ? fromBase64(c.extra.sound) : null;
  if (mine?.length === D.SIZE) { r.mapped.push('the whole sound'); return { data: mine, report: r }; }
  const d = base?.length === D.SIZE ? Uint8Array.from(base) : I.initSound(), io = paramIO(P.SOUND, r), set = (k, v, what) => io.set(d, k, v, what);
  if (c.name) { D.putName(d, String(c.name).slice(0, 16).replace(/[^ -~]/g, ' ')); r.mapped.push('name'); if (String(c.name).trim().length > 16) r.approximated.push('the name (16 characters)'); }
  const list = (c.osc || []).filter((o) => o?.wave && o.on !== false && o.level !== 0); if (list.length > 4) r.dropped.push(`${list.length - 4} more oscillators`);
  const env = c.amp?.env, f = c.filter, vib = Math.abs(c.pitch?.lfo1 || 0) >= Math.abs(c.pitch?.lfo2 || 0) ? [c.pitch?.lfo1, 0] : [c.pitch?.lfo2, 1], wah = Math.abs(f?.lfo2 || 0) >= Math.abs(f?.lfo1 || 0) ? [f?.lfo2, 1] : [f?.lfo1, 0], trem = Math.abs(c.amp?.lfo1 || 0) >= Math.abs(c.amp?.lfo2 || 0) ? [c.amp?.lfo1, 0] : [c.amp?.lfo2, 1];
  for (let t = 0; t < 4; t++) {
    const o = list[t], k = `t${t + 1}`; set(`tone${t + 1}On`, o ? 1 : t === 0 ? 1 : 0); if (!o) continue;
    const name = String(o.wave).replace(/^(rom|sample):/, ''); let hit = SYNTH[o.wave] && waveFor(SYNTH[o.wave]); const exact = !!hit;
    if (!hit && /^(rom|sample):/.test(o.wave)) { const i = nearestName(name, NAMES); if (i >= 0) hit = WAVES[i]; }
    if (!hit) hit = waveFor(SYNTH.saw);
    if (exact || hit[1] === name) r.mapped.push('waveforms'); else r.approximated.push(`waveform ${name} as ${hit[1]}`);
    for (const at of [217 + 81 * t + 2, ...[3, 5, 7, 9].map((x) => 541 + 43 * t + x)]) { d[at] = hit[0] >> 8; d[at + 1] = hit[0] & 255; }
    const semis = { 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0); set(`${k}Shift`, clamp(semis, -24, 24), 'pitch'); if (Math.abs(semis) > 24) r.approximated.push('the pitch (24 semitones at most)');
    set(`${k}Detune`, clamp(((Number(o.fine) || 0) * 128) / 50, -128, 127)); set(`${k}Level`, 127 * Math.min(1, o.level ?? 1), 'levels');
    if (o.sync) r.dropped.push('oscillator sync'); if (o.pulseWidth !== undefined || o.pwmDepth) r.dropped.push('pulse width');
    if (env) { const p = (n) => (num(env[n]) ? 100 * env[n] : undefined); set(`${k}AA`, p('attack'), 'amplifier envelope'); set(`${k}AD1`, p('decay')); set(`${k}AS1`, p('sustain')); set(`${k}AS2`, p('sustain')); set(`${k}AR`, p('release')); }
    if (f) {
      const steep = (f.slope ?? 12) >= 24, mode = { lpf: steep ? 3 : 1, hpf: steep ? 4 : 2, bpf: 5 }[f.type] ?? 1; set(`${k}FMode`, mode, 'filter type'); set(`${k}EqG`, 7); set(`${k}Cutoff`, num(f.cutoff) ? 127 * f.cutoff : undefined, 'filter cutoff'); set(`${k}Reso`, num(f.resonance) ? 5 * f.resonance : undefined, 'resonance');
      set(`${k}FTotal`, num(f.envDepth) ? clamp(50 * f.envDepth, -50, 50) : undefined, 'filter envelope depth'); if (f.env) { const p = (n) => (num(f.env[n]) ? 100 * f.env[n] : undefined); set(`${k}FA`, p('attack')); set(`${k}FD1`, p('decay')); set(`${k}FS1`, num(f.env.sustain) ? 100 * f.env.sustain - 50 : undefined); set(`${k}FR`, p('release'), 'filter envelope'); }
      if (f.keyTrack) r.dropped.push('filter key track');
    }
    for (const [kind, key, [depth, n]] of [['pitch', 'PitchLfo', vib], ['filter', 'FilterLfo', wah], ['amp', 'AmpLfo', trem]]) {
      if (!depth) continue; set(`${k}${key}`, depth < 0 ? 3 : 2); if (t) continue; const l = c.lfo?.[n] ?? {}; set(`${kind}Lfo1Depth`, 127 * Math.min(1, Math.abs(depth)), `LFO to ${kind === 'amp' ? 'amplitude' : kind}`);
      if (num(l.rate)) set(`${kind}Lfo1Speed`, 127 * l.rate); if (num(l.fade)) set(`${kind}Lfo1Delay`, 30 * l.fade); const w = LFO_WAVES.indexOf(l.wave); if (w >= 0) set(`${kind}Lfo1Wave`, w); else if (l.wave) r.approximated.push(`LFO waveform ${l.wave} as sine`);
    }
    if (c.velocity) set(`${k}Touch`, c.velocity.on === false ? 0 : num(c.velocity.depths?.level) ? clamp(50 * c.velocity.depths.level, -50, 50) : undefined, 'velocity');
  }
  if (num(c.voice?.octave)) { set('octave', 8 + clamp(c.voice.octave, -2, 2), 'octave'); }
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push(`${c.voice.mode} mode (a setting of the part)`); if (c.voice?.portamento?.on) r.dropped.push('portamento');
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation'); if (c.pitch?.envDepth) r.dropped.push('the pitch envelope');
  for (const [what, e] of Object.entries(c.effects || {})) {
    if (!(e?.level > 0)) continue; const rev = what === 'reverb', at = rev ? 186 : 140, ids = Object.keys(D.FX).map(Number).filter((t) => EFFECT_OF(t) === what);
    if (!ids.length || (!rev && what !== 'modulation' && what !== 'delay') || (!rev && d[136])) { r.dropped.push(e.type ? `${what}: ${e.type}` : what); continue; }
    const i = nearestName(e.type ?? '', ids.map((t) => D.FX[t][0])), id = ids[i < 0 ? 0 : i]; d[at] = id; effectStart(d, at); d[rev ? 137 : 136] = clamp(127 * e.level, 0, 127); (i < 0 ? r.approximated : r.mapped).push(`${what}: ${e.type ?? 'effect'}${i < 0 ? ` as ${D.FX[id][0]}` : ''}`);
  }
  return { data: d, report: tidy(r) };
}
/** Middle values for the settings of the type now in the block (the unit loads its own when it takes the type). */
function effectStart(d, at) {
  for (const s of P.LAYOUTS[d[at]] ?? []) { const v = s.options ? s.options[s.options.length >> 2][0] : /Volume|wet/i.test(s.label) ? s.max : Math.round(Math.max(0, s.min) + (s.max - Math.max(0, s.min)) / 3), o = at + s.at; if (s.len === 1) d[o] = v & 255; else { const w = d[o] | (d[o + 1] << 8), sh = s.shift ?? 0, mask = (s.bits ? 2 ** s.bits - 1 : 65535) << sh, n = (w & ~mask) | (v << sh); d[o] = n & 255; d[o + 1] = (n >> 8) & 255; } }
}

// ------------------------------------------------------------------ drum kits, and one drum sound
const DRUMS = D.DRUMS, DRUM_NAMES = DRUMS.map(([, n]) => n);
const soundName = (x) => String(x.name || x.sound || x.label || '').replace(/^(rom|sample):/, '');
export function kitToCommon(d, _ctx, one = false) {
  const extra = { family: FAMILY, model: FAMILY, [one ? 'drum' : 'kit']: toBase64(d), match: hashBytes(d.subarray(16)) };
  if (one) return { model: COMMON_MODEL, kind: 'rhythm', name: D.nameOf(d, 0, 13), notes: [{ note: 36, name: D.nameOf(d, 0, 13), level: d[24] / 127, pan: (Math.min(127, d[19]) - 64) / 63, coarse: (d[22] << 24) >> 24 }], extra };
  const notes = []; for (let n = 0; n < 128; n++) { const name = P.drumName(d[P.KIT_KEYS + 2 * n] | (d[P.KIT_KEYS + 1 + 2 * n] << 8)); if (name !== 'Silent') notes.push({ note: n, name }); }
  return { model: COMMON_MODEL, kind: 'rhythm', name: D.nameOf(d), notes, extra };
}
export function kitFromCommon(c, base, _ctx, one = false) {
  const r = emptyReport(), size = one ? D.NOTE : D.KIT, own = c.extra?.family === FAMILY && c.extra[one ? 'drum' : 'kit'] ? fromBase64(c.extra[one ? 'drum' : 'kit']) : null;
  if (own?.length === size) { r.mapped.push(one ? 'the whole drum sound' : 'the whole kit'); return { data: own, report: r }; }
  const d = base?.length === size ? Uint8Array.from(base) : one ? I.initNote() : I.initKit(), notes = (Array.isArray(c.notes) ? c.notes : []).filter((x) => num(x?.note));
  D.putName(d, String(c.name ?? '').slice(0, one ? 13 : 16).replace(/[^ -~]/g, ' '), 0, one ? 13 : 16); r.mapped.push('name');
  if (one) {
    const x = notes[0]; if (x) { const i = nearestName(soundName(x), D.TEMPLATES.map(([, n]) => bare(n))); if (i >= 0) { const [v] = D.TEMPLATES[i]; d[20] = v & 255; d[21] = v >> 8; r.approximated.push(`${x.name} as ${bare(D.TEMPLATES[i][1])}`); } if (num(x.level)) d[24] = clamp(127 * x.level, 0, 127); }
    if (notes.length > 1) r.dropped.push(`${notes.length - 1} more drum sounds (one key only)`); return { data: d, report: tidy(r) };
  }
  for (const x of notes) {
    const n = x.note; if (!(n >= 0 && n < 128)) continue; const i = nearestName(soundName(x), DRUM_NAMES); if (i < 0) { r.dropped.push(`key ${P.noteName(n)}: ${x.name ?? 'no name'}`); continue; }
    const v = DRUMS[i][0]; d[P.KIT_KEYS + 2 * n] = v & 255; d[P.KIT_KEYS + 1 + 2 * n] = v >> 8; if (DRUM_NAMES[i] === x.name) r.mapped.push('drum sounds'); else r.approximated.push(`${x.name} as ${DRUM_NAMES[i]}`);
  }
  if (notes.some((x) => num(x.level) || x.coarse || x.fine || x.pan)) r.dropped.push('level, tuning and panning of the keys');
  return { data: d, report: tidy(r) };
}

/** A combination: eight parts. Their sounds stay in the unit; another format gets only their places. */
const PLACE = new Map(D.PLACES), COMBI_FAMILY = `${FAMILY}-combi`;
export function combiToCommon(d) {
  const { get } = paramIO(P.COMBI_PARAMS), parts = [];
  for (let i = 0; i < 8; i++) {
    const g = (k) => get(d, `p${i + 1}${k}`); if (!g('internal') || !g('volume')) continue; const v = g('sound');
    parts.push({ on: true, name: PLACE.get(v) ?? '', channel: g('channel') & 15, program: { number: v & 127, group: v >> 8 }, level: g('volume') / 127, pan: clamp((g('pan') - 64) / 63, -1, 1), transpose: g('shift') - 64, fine: Math.round((g('fine') - 128) * 100 / 128), low: g('keyLow'), high: g('keyHigh'), velLow: g('velLow'), velHigh: g('velHigh') });
  }
  return { model: COMMON_MODEL, kind: 'performance', name: D.nameOf(d, 2), keyMode: 'multi', parts, extra: { family: COMBI_FAMILY, data: toBase64(d), match: hashBytes(d) } };
}
export function combiFromCommon(c, base) {
  const r = emptyReport(), own = c.extra?.family === COMBI_FAMILY && c.extra.data ? fromBase64(c.extra.data) : null;
  if (own?.length === D.COMBI) { r.mapped.push('the whole combination'); return { data: own, report: r }; }
  const d = base?.length === D.COMBI ? Uint8Array.from(base) : I.initCombi(), { set } = paramIO(P.COMBI_PARAMS), parts = (Array.isArray(c.parts) ? c.parts : []).filter((x) => x && x.on !== false);
  D.putName(d, String(c.name ?? '').slice(0, 16).replace(/[^ -~]/g, ' '), 2); r.mapped.push('name');
  for (let i = 0; i < 8; i++) {
    const x = parts[i], w = (k, v) => set(d, `p${i + 1}${k}`, v); w('internal', x ? 1 : 0); if (!x) continue;
    const put = (k, v, lo, hi) => { if (num(v)) w(k, clamp(Math.round(v), lo, hi)); };
    put('channel', x.channel, 0, 15); put('volume', num(x.level) ? x.level * 127 : NaN, 0, 127); put('pan', num(x.pan) ? 64 + x.pan * 63 : NaN, 0, 127); put('shift', 64 + x.transpose, 31, 100); put('fine', 128 + x.fine * 1.28, 0, 255);
    put('keyLow', x.low, 0, 127); put('keyHigh', x.high, 0, 127); put('velLow', x.velLow, 0, 127); put('velHigh', x.velHigh, 0, 127);
  }
  if (parts.length) { r.mapped.push('levels, panning, tuning and key ranges of the parts'); r.dropped.push('the sounds of the parts: choose them here'); }
  if (parts.length > 8) r.dropped.push(`${parts.length - 8} more parts (a combination has 8)`);
  return { data: d, report: tidy(r) };
}
