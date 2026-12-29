// KN5000 panels and panel memories to and from the common format: the parts with their levels, panning, tuning and channels.
// The sounds stay in the unit; another format gets their places only.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, nearestName, adsr, hashBytes, clamp, paramIO } from './translate-helpers.js';
import * as D from './technics-kn5000-data.js';
import * as P from './technics-kn5000-params.js';
import * as I from './technics-kn5000-init.js';
import * as S from './technics-kn5000-sound.js';

const num = Number.isFinite, KINDS = { panel: { size: D.PANEL, name: D.NAME_AT, init: I.initPanel, params: P.PANEL }, memory: { size: D.MEMORY, name: D.NAME_AT - 32, init: I.initMemory, params: P.MEMORY } };
/** The parts that another unit can play: the keyboard parts, 4 to 16, and those of the rhythm. */
const PARTS = D.PARTS.filter((p) => p.id < 0x16);
function toCommon(kind, d) {
  const k = KINDS[kind], { get } = paramIO(k.params), parts = [];
  for (const { key, id } of PARTS) {
    const g = (x) => get(d, `${key}${x}`), sound = g('Sound'); if (!g('Volume')) continue;
    parts.push({ on: true, name: D.soundText.get(sound) ?? '', channel: g('Channel') & 15, program: { number: (sound >> 8) & 127, group: sound & 127 }, level: g('Volume') / 127, pan: clamp((g('Pan') - 64) / 63, -1, 1), transpose: g('Shift') - 64, fine: Math.round(((g('Tuning') - 128) * 100) / 128), part: id });
  }
  return { model: COMMON_MODEL, kind: 'performance', name: D.nameOf(d, k.name), keyMode: 'multi', tempo: get(d, 'tempo'), parts, extra: { family: `technics-kn5000-${kind}`, data: toBase64(d), match: hashBytes(d) } };
}
function fromCommon(kind, c, base) {
  const k = KINDS[kind], r = emptyReport(), mine = c.extra?.data && /^technics-kn5000-(panel|memory)/.test(c.extra.family) ? fromBase64(c.extra.data) : null;
  if (mine?.length === k.size) { r.mapped.push('all settings'); return { data: mine, report: r }; }
  const from = base?.length === k.size ? Uint8Array.from(base) : k.init();
  if (mine && [D.PANEL, D.MEMORY].includes(mine.length)) { r.mapped.push('all settings of a panel memory'); return { data: kind === 'panel' ? D.memoryToPanel(mine, from) : D.panelToMemory(mine), report: r }; }
  const { set } = paramIO(k.params), parts = (Array.isArray(c.parts) ? c.parts : []).filter((x) => x && x.on !== false);
  D.putName(from, String(c.name ?? '').slice(0, 16).replace(/[^ -~]/g, ' '), k.name); r.mapped.push('name');
  if (num(c.tempo)) { set(from, 'tempo', clamp(Math.round(c.tempo), 40, 300)); r.mapped.push('tempo'); }
  for (let i = 0; i < 16; i++) {
    const x = parts[i], { key } = PARTS[i], put = (n, v, lo, hi) => { if (num(v)) set(from, `${key}${n}`, clamp(Math.round(v), lo, hi)); }; if (!x) { if (parts.length) set(from, `${key}Volume`, 0); continue; }
    put('Channel', x.channel, 0, 15); put('Volume', num(x.level) ? x.level * 127 : NaN, 0, 127); put('Pan', num(x.pan) ? 64 + x.pan * 63 : NaN, 0, 127); put('Shift', num(x.transpose) ? 64 + x.transpose : NaN, 0x34, 0x4c); put('Tuning', num(x.fine) ? 128 + x.fine * 1.28 : NaN, 0, 255);
  }
  if (parts.length) { r.mapped.push('levels, panning, tuning and channels of the parts'); r.dropped.push('the sounds of the parts: choose them here'); }
  if (parts.length > 16) r.dropped.push(`${parts.length - 16} more parts (16 fit)`);
  return { data: from, report: tidy(r) };
}
export const panelToCommon = (d) => toCommon('panel', d), panelFromCommon = (c, base) => fromCommon('panel', c, base);
export const memoryToCommon = (d) => toCommon('memory', d), memoryFromCommon = (c, base) => fromCommon('memory', c, base);

// ------------------------------------------------------------------ user sounds, drum sounds and the user kit
// A tone is a waveform with its own filter and envelopes; the common format has one filter and one amplifier, so those of the first
// tone that is on are used. The names of the waveforms are not in the updates of the unit: another format gets their numbers.
const LFO_WAVES = ['sine', 'triangle', 'square', 'saw'], TYPES = [null, 'lpf', 'hpf', 'lpf', 'hpf', 'bpf'], SLOPES = [12, 12, 12, 24, 24, 12], SOUND_FAMILY = 'technics-kn5000-sound';
const waveText = (d, o) => `Waveform ${(d[o + 1] & 15) * 128 + (d[o] & 127)} bank ${(d[o + 1] >> 6) + 1}`;
const pack = (what, d) => ({ family: SOUND_FAMILY, [what]: toBase64(d), match: hashBytes(d.subarray(16)) }), own = (c, what, size) => { const d = c.extra?.family === SOUND_FAMILY && c.extra[what] ? fromBase64(c.extra[what]) : null; return d?.length === size ? d : null; };
const cleanName = (c, n) => String(c.name ?? '').slice(0, n).replace(/[^ -~]|[{}]/g, ' ');
export function soundToCommon(d) {
  const { get } = paramIO(S.SOUND), g = (k) => get(d, k), on = [0, 1, 2, 3].filter((t) => g(`tone${t + 1}On`)), t = on[0] ?? 0, k = `t${t + 1}`, mode = g(`${k}FMode`), u = (key, max = 100) => g(key) / max;
  const osc = on.map((x) => ({ wave: `rom:${waveText(d, 426 + 11 * x + 3)}`, coarse: g(`t${x + 1}Shift`), fine: g(`t${x + 1}Detune`), level: g(`t${x + 1}Level`) / 127 }));
  const lfoAt = (kind, key) => { const v = g(key); if (!v) return null; const n = (v >> 2) + 1; return { sign: v & 1 ? -1 : 1, depth: g(`${kind}Lfo${n}Depth`) / 127, rate: g(`${kind}Lfo${n}Speed`) / 127, fade: g(`${kind}Lfo${n}Delay`) / 30, wave: LFO_WAVES[g(`${kind}Lfo${n}Wave`)] }; };
  const pitch = lfoAt('pitch', `${k}PitchLfo`), amp = lfoAt('amp', `${k}AmpLfo`), filter = lfoAt('filter', `${k}FilterLfo`), dig = S.DIGITAL[g('digType')];
  return {
    model: COMMON_MODEL, kind: 'patch', name: D.nameOf(d, 0), voice: { mode: 'poly', octave: g('octave') - 8 }, osc, ...(pitch ? { pitch: { lfo1: pitch.sign * pitch.depth } } : {}),
    ...(TYPES[mode] ? { filter: { type: TYPES[mode], slope: SLOPES[mode], cutoff: u(`${k}Cutoff`, 127), resonance: g(`${k}Reso`) / 5, envDepth: g(`${k}FTotal`) / 50, ...(filter ? { lfo2: filter.sign * filter.depth } : {}), env: adsr(u(`${k}FA`), u(`${k}FD1`), clamp(50 + g(`${k}FS1`), 0, 100) / 100, u(`${k}FR`)) } } : {}),
    amp: { level: 1, pan: 'off', ...(amp ? { lfo1: amp.sign * amp.depth } : {}), env: adsr(u(`${k}AA`), u(`${k}AD1`), u(`${k}AS2`), u(`${k}AR`)) }, lfo: [pitch, filter].map((l) => (l ? { wave: l.wave, rate: l.rate, fade: l.fade } : { wave: 'sine', rate: 0.5 })),
    ...(g('digOn') && dig ? { effects: { [/delay/.test(dig) ? 'delay' : 'modulation']: { type: dig, level: 1 } } } : {}), velocity: { on: true, depths: { level: g(`${k}Touch`) / 50 } }, extra: pack('sound', d),
  };
}
export function soundFromCommon(c, base) {
  const r = emptyReport(), mine = own(c, 'sound', S.SOUND_SIZE); if (mine) { r.mapped.push('the whole sound'); return { data: mine, report: r }; }
  const d = base?.length === S.SOUND_SIZE ? Uint8Array.from(base) : S.initSound(), io = paramIO(S.SOUND, r), set = (k, v, what) => io.set(d, k, v, what), name = cleanName(c, 16);
  if (name) { D.putName(d, name, 0); r.mapped.push('name'); if (String(c.name).trim().length > 16) r.approximated.push('the name (16 characters)'); }
  const list = (c.osc || []).filter((o) => o?.wave && o.on !== false && o.level !== 0); if (list.length > 4) r.dropped.push(`${list.length - 4} more oscillators`); if (list.length) r.dropped.push('the waveforms: choose them here');
  const env = c.amp?.env, f = c.filter, big = (a, b, n) => (Math.abs(a || 0) >= Math.abs(b || 0) ? [a, n] : [b, 1 - n]), vib = big(c.pitch?.lfo1, c.pitch?.lfo2, 0), wah = big(f?.lfo2, f?.lfo1, 1), trem = big(c.amp?.lfo1, c.amp?.lfo2, 0);
  for (let t = 0; t < 4; t++) {
    const o = list[t], k = `t${t + 1}`; set(`tone${t + 1}On`, o ? 1 : t ? 0 : 1); if (!o) continue;
    if (t) { d.set(d.subarray(104, 106), 104 + 81 * t); d.set(d.subarray(426, 437), 426 + 11 * t); }
    const semis = { 'wide-': -24, 'wide+': 24 }[o.coarse] ?? (Number(o.coarse) || 0); set(`${k}Shift`, clamp(semis, -24, 24), 'pitch'); if (Math.abs(semis) > 24) r.approximated.push('the pitch (24 semitones at most)'); set(`${k}Detune`, clamp(Number(o.fine) || 0, -50, 50)); set(`${k}Level`, 127 * Math.min(1, o.level ?? 1), 'levels');
    if (o.sync) r.dropped.push('oscillator sync'); if (o.pulseWidth !== undefined || o.pwmDepth) r.dropped.push('pulse width');
    if (env) { const p = (n) => (num(env[n]) ? 100 * env[n] : undefined); set(`${k}AA`, p('attack'), 'amplifier envelope'); set(`${k}AD1`, p('decay')); set(`${k}AS1`, p('sustain')); set(`${k}AS2`, p('sustain')); set(`${k}AR`, p('release')); }
    if (f) {
      const steep = (f.slope ?? 12) >= 24, mode = { lpf: steep ? 3 : 1, hpf: steep ? 4 : 2, bpf: 5 }[f.type] ?? 1; set(`${k}FMode`, mode, 'filter type'); set(`${k}EqG`, mode === 5 ? 2 : 7); set(`${k}Cutoff`, num(f.cutoff) ? clamp(127 * f.cutoff, 0, mode === 5 ? 95 : 127) : undefined, 'filter cutoff'); set(`${k}Reso`, num(f.resonance) ? 5 * f.resonance : undefined, 'resonance');
      set(`${k}FTotal`, num(f.envDepth) ? clamp(50 * f.envDepth, -50, 50) : undefined, 'filter envelope depth'); if (f.env) { const p = (n) => (num(f.env[n]) ? 100 * f.env[n] : undefined); set(`${k}FA`, p('attack')); set(`${k}FD1`, p('decay')); set(`${k}FS1`, num(f.env.sustain) ? 100 * f.env.sustain - 50 : undefined); set(`${k}FR`, p('release'), 'filter envelope'); }
      if (f.keyTrack) r.dropped.push('filter key track');
    }
    for (const [kind, key, [depth, n]] of [['pitch', 'PitchLfo', vib], ['filter', 'FilterLfo', wah], ['amp', 'AmpLfo', trem]]) {
      if (!depth) continue; set(`${k}${key}`, depth < 0 ? 3 : 2); if (t) continue; const l = c.lfo?.[n] ?? {}; set(`${kind}Lfo1Depth`, 127 * Math.min(1, Math.abs(depth)), `LFO to ${kind === 'amp' ? 'amplitude' : kind}`);
      if (num(l.rate)) set(`${kind}Lfo1Speed`, 127 * l.rate); if (num(l.fade)) set(`${kind}Lfo1Delay`, 30 * l.fade); const w = LFO_WAVES.indexOf(l.wave); if (w >= 0) set(`${kind}Lfo1Wave`, w); else if (l.wave) r.approximated.push(`LFO waveform ${l.wave} as sine`);
    }
    if (c.velocity) set(`${k}Touch`, c.velocity.on === false ? 0 : num(c.velocity.depths?.level) ? clamp(50 * c.velocity.depths.level, -50, 50) : undefined, 'velocity');
  }
  if (num(c.voice?.octave)) set('octave', 8 + clamp(c.voice.octave, -2, 2), 'octave'); if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push(`${c.voice.mode} mode`); if (c.voice?.portamento?.on) r.dropped.push('portamento');
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('ring and cross modulation'); if (c.pitch?.envDepth) r.dropped.push('the pitch envelope');
  for (const [what, e] of Object.entries(c.effects || {})) {
    if (!(e?.level > 0)) continue; const v = what === 'delay' ? 8 : what === 'modulation' ? nearestName(e.type ?? '', S.DIGITAL) : -1; if (what === 'reverb') { set('reverb', 127 * Math.min(1, e.level), 'reverb depth'); continue; }
    if (what !== 'delay' && what !== 'modulation') { r.dropped.push(e.type ? `${what}: ${e.type}` : what); continue; } const id = v < 0 ? 2 : v; set('digType', id); set('digOn', 1); (S.DIGITAL[id] === e.type ? r.mapped : r.approximated).push(`${what}: ${e.type ?? 'effect'}${S.DIGITAL[id] === e.type ? '' : ` as ${S.DIGITAL[id]}`}`);
  }
  return { data: d, report: tidy(r) };
}
export const drumToCommon = (d) => { const { get } = paramIO(S.DRUM); return { model: COMMON_MODEL, kind: 'rhythm', name: D.nameOf(d, 0, S.DRUM_NAME), notes: [{ note: 36, name: D.nameOf(d, 0, S.DRUM_NAME), level: get(d, 't1Level') / 127, pan: clamp((get(d, 't1Pan') - 64) / 63, -1, 1), coarse: get(d, 't1Shift'), fine: get(d, 't1Tune') }], extra: pack('drum', d) }; };
export function drumFromCommon(c, base) {
  const r = emptyReport(), mine = own(c, 'drum', S.DRUM_SIZE); if (mine) { r.mapped.push('the whole drum sound'); return { data: mine, report: r }; }
  const d = base?.length === S.DRUM_SIZE ? Uint8Array.from(base) : S.initDrum(), io = paramIO(S.DRUM, r), notes = (Array.isArray(c.notes) ? c.notes : []).filter((x) => num(x?.note)), x = notes[0]; D.putName(d, cleanName(c, S.DRUM_NAME), 0, S.DRUM_NAME); r.mapped.push('name');
  if (x) { if (num(x.level)) io.set(d, 't1Level', clamp(127 * x.level, 0, 127), 'level'); if (num(x.pan)) io.set(d, 't1Pan', clamp(64 + 63 * x.pan, 0, 127), 'panning'); if (num(x.coarse)) io.set(d, 't1Shift', clamp(x.coarse, -50, 50), 'pitch'); if (num(x.fine)) io.set(d, 't1Tune', clamp(x.fine, -50, 50)); r.dropped.push('the waveform: choose it here'); }
  if (notes.length > 1) r.dropped.push(`${notes.length - 1} more drum sounds (one key only)`); return { data: d, report: tidy(r) };
}
export function kitToCommon(d) { const notes = []; for (let n = 0; n < 128; n++) notes.push({ note: n, name: (d[40 + 2 * n] & 0x30) === 0x20 ? 'User drum sound' : `Drum sound ${d[39 + 2 * n] & 127}` }); return { model: COMMON_MODEL, kind: 'rhythm', name: D.nameOf(d, 0), notes, extra: pack('kit', d) }; }
export function kitFromCommon(c, base) {
  const r = emptyReport(), mine = own(c, 'kit', S.KIT_SIZE); if (mine) { r.mapped.push('the whole kit'); return { data: mine, report: r }; }
  const d = base?.length === S.KIT_SIZE ? Uint8Array.from(base) : S.initKit(); D.putName(d, cleanName(c, 16), 0); r.mapped.push('name'); if (c.notes?.length) r.dropped.push('the drum sounds of the keys: edit them on the page Drum sound'); return { data: d, report: tidy(r) };
}
