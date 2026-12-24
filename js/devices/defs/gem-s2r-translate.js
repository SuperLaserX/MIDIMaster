// Generalmusic S2 / S3 Turbo and S2R sounds, kits, performances and effects <-> the shared model of the Head Library (core/mainlib/common.js).
// The unit's own bytes travel with each and come back whole. For other instruments: waves by name, filters, envelopes, LFO, the main settings of an
// effect. A sound from elsewhere gets the ROM wave with the nearest name, a kit the unit's own sounds.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { EFFECT_TYPES, WAVES, effectSetting, ownSound } from './gem-s2r-data.js';
import { clamp, effectKind, hashBytes, nearestName, paramIO, tidy } from './translate-helpers.js';
import * as P from './gem-s2r-params.js';

const FAMILY = 'gem-s2', upTo = (n) => Array.from({ length: n }, (_, i) => i), num = (v) => typeof v === 'number' && Number.isFinite(v);
const plain = (name) => String(name ?? '').replace(/[^ -~]/g, ' '), s8 = (v) => (v > 127 ? v - 256 : v);
const PARAMS = { sound: P.soundParams(), kit: P.kitParams(), performance: P.performanceParams() };
const extra = (key, d, from = 18) => ({ extra: { family: FAMILY, model: 'gem-s2r', [key]: toBase64(Uint8Array.from(d)), match: hashBytes(d.slice(from)) } });
function own(c, key, size, r) {
  if (c?.extra?.family !== FAMILY || !c.extra[key]) return null;
  const data = fromBase64(c.extra[key]); if (data.length !== size) return null;
  r.mapped.push('every setting'); return { data, report: r };
}

// ------------------------------------------------------------------ waves
const SHAPES = { sine: 'Sinus_Wv', triangle: 'Trian_Wv', 'triangle-mod': 'Trian_Wv', saw: 'Saw_Wv', supersaw: 'Sup_Saw_Wv', feedback: 'Saw_Wv', square: 'Square_Wv', pulse: 'Pulse_25Wv', noise: 'Noise' };
const shapeOf = (name) => Object.entries(SHAPES).find(([k, w]) => w === name && k !== 'triangle-mod' && k !== 'feedback')?.[0];
function waveFor(o, r) {
  const w = String(o?.wave ?? ''), name = w.replace(/^(rom|sample):/, ''), i = SHAPES[w] ? WAVES.indexOf(SHAPES[w]) : nearestName(name.replace(/_/g, ' '), WAVES.map((x) => x.replace(/_/g, ' ')));
  if (i < 0) { if (w) r.approximated.push(`Wave ${name}: a piano instead, choose another`); return 1; }
  if (SHAPES[w] || WAVES[i] === name) r.mapped.push(`Wave ${WAVES[i]}`); else r.approximated.push(`Wave ${name} -> ${WAVES[i]}`);
  return i + 1;
}

// ------------------------------------------------------------------ sound
const LFO_TO = ['sine', 'triangle', 'saw', 'square', 'random', 'sample-hold'];
const LFO_FROM = { sine: 0, triangle: 1, 'triangle-mod': 1, saw: 2, 'saw-up': 2, 'saw-down': 2, square: 3, pulse: 3, random: 4, 'sample-glide': 4, noise: 4, 'sample-hold': 5 };
const FILTERS = [null, 'lpf', 'hpf', 'bpf', 'bpf', 'bpf'], stage = (id) => P.ENVELOPES.find((e) => e.id === id);
function adsr(d, id, full) {
  const on = P.readStages(d, stage(`${id}On`)).stages, off = P.readStages(d, stage(`${id}Off`)).stages, sum = (l) => Math.min(1, l.reduce((a, s) => a + s.time, 0) / 127), top = on.reduce((k, s, i) => (s.level > on[k].level ? i : k), 0);
  return { attack: sum(on.slice(0, top + 1)), decay: sum(on.slice(top + 1)), sustain: on.length ? Math.max(0, on.at(-1).level / full) : 0, release: sum(off) };
}
export function soundToCommon(d) {
  const { get } = paramIO(PARAMS.sound), g = (k) => get(d, k), kind = P.structureOf(d), osc = (n) => { const name = WAVES[P.waveOf(d, n) - 1] ?? 'Empty', k = n ? '2' : ''; return { wave: shapeOf(name) ?? `rom:${name}`, coarse: g(`transpose${k}`), fine: Math.round((g(`fine${k}`) * 100) / 64) }; };
  const single = kind === P.STRUCTURE.single, f = single ? 0 : [1, 2].find((n) => g(`f${n}.type`) > 0) ?? 0;
  return {
    model: COMMON_MODEL, kind: 'patch', name: P.soundName(d), voice: { mode: 'poly' }, osc: kind === P.STRUCTURE.osc ? [osc(0), osc(1)] : [osc(0)], ...(kind === P.STRUCTURE.osc ? { mix: { balance: g('balance') / 127 } } : {}),
    pitch: { lfo1: g('lfo0') / 7, envDepth: g('pitchEnv1') / 7 },
    ...(f ? { filter: { type: FILTERS[g(`f${f}.type`)], cutoff: g(`f${f}.cutoff`) / 191, resonance: g(`f${f}.resonance`) / 127, envDepth: g(`filterEnv${f}`) / 10, lfo1: g(`lfo${f + 1}`) / 7, env: adsr(d, 'filter', 50) } } : {}),
    amp: { level: g('volume') / 127, lfo1: g('lfo1') / 7, env: adsr(d, 'amp', 100) }, lfo: [{ wave: LFO_TO[g('lfoWave')] ?? 'sine', rate: g('lfoRate') / 200, fade: g('lfoDelay') / 64 }],
    velocity: { on: g('volumeDyn') !== 0, depths: { amp: g('volumeDyn') / 7 } }, effects: {}, ...extra('sound', d),
  };
}
export function soundFromCommon(c) {
  const r = emptyReport(), whole = own(c, 'sound', P.SOUND_SIZE, r); if (whole) return whole;
  const d = P.initSound(), { set } = paramIO(PARAMS.sound, r), oscs = (c.osc || []).filter((o) => o && o.on !== false);
  const f = c.filter, two = oscs.length > 1 && !f; if (two) set(d, 'structure', P.STRUCTURE.osc);
  oscs.slice(0, two ? 2 : 1).forEach((o, i) => { const k = i ? '2' : ''; set(d, `wave${k}`, waveFor(o, r)); if (num(o.coarse)) set(d, `transpose${k}`, o.coarse, `Oscillator ${i + 1} pitch`); if (num(o.fine)) set(d, `fine${k}`, (o.fine * 64) / 100); });
  if (two && num(c.mix?.balance)) set(d, 'balance', c.mix.balance * 127, 'Balance');
  if (oscs.length > (two ? 2 : 1)) r.dropped.push(two ? 'Oscillators after the second' : 'Oscillators after the first: a sound has two waves or filters');
  if (f) {
    const type = { lpf: 1, hpf: 2, bpf: 3 }[f.type || 'lpf']; set(d, 'f1.type', type ?? 1, 'Filter'); if (!type) r.approximated.push('Filter type');
    set(d, 'f1.cutoff', (f.cutoff ?? 1) * 191); set(d, 'f1.resonance', (f.resonance ?? 0) * 127); set(d, 'filterEnv1', (f.envDepth ?? 0) * 10); set(d, 'lfo2', (f.lfo1 ?? 0) * 7);
  }
  const stages = (env, id, full) => {
    if (!env) return; const t = (v) => (v ?? 0) * 127, level = (env.sustain ?? 1) * full;
    P.writeStages(d, stage(`${id}On`), { stages: [{ time: t(env.attack), level: full }, { time: t(env.decay), level }] }); P.writeStages(d, stage(`${id}Off`), { stages: [{ time: t(env.release), level: 0 }] }); r.approximated.push(`${id === 'amp' ? 'Amplitude' : 'Filter'} envelope as stages`);
  };
  stages(c.amp?.env, 'amp', 100); stages(f?.env, 'filter', 50);
  if (num(c.amp?.level)) set(d, 'volume', c.amp.level * 127, 'Volume');
  set(d, 'pitchEnv1', (c.pitch?.envDepth ?? 0) * 7); set(d, 'lfo0', (c.pitch?.lfo1 ?? 0) * 7); set(d, 'lfo1', (c.amp?.lfo1 ?? 0) * 7);
  const l = c.lfo?.[0]; if (l) { set(d, 'lfoWave', LFO_FROM[l.wave] ?? 1, 'LFO 1'); if (num(l.rate)) set(d, 'lfoRate', l.rate * 200); if (num(l.fade)) set(d, 'lfoDelay', l.fade * 64); }
  if (num(c.velocity?.depths?.amp)) set(d, 'volumeDyn', c.velocity.depths.amp * 7);
  if (c.lfo?.[1]) r.dropped.push('LFO 2');
  const v = c.voice || {}; if ((v.mode && v.mode !== 'poly') || v.portamento?.on || num(v.bendUp)) r.dropped.push('Mono, portamento and pitch bend range: the performance has them');
  if (Object.values(c.effects || {}).some((x) => x?.type)) r.dropped.push('Effects: the performance has them');
  P.putName(d, 0, plain(c.name)); return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ kit
const OWN = upTo(128).flatMap((p) => upTo(16).flatMap((v) => { const s = ownSound(p, v); return s && !P.isKit(s.kind) ? [{ program: p, variation: v, name: s.name, plain: s.name.replace(/_/g, ' ') }] : []; }));
export function kitToCommon(d) {
  const { get } = paramIO(PARAMS.kit), notes = P.keysInUse(d).map((note) => {
    const at = P.keyAt(note) + 2, l = P.nameAt(d, at) === 'Empty' ? 2 : 1, g = (k) => get(d, `k${note}.${l}.${k}`);
    return { note, wave: `rom:${P.nameAt(d, at + 0x1a * (l - 1))}`, coarse: g('transpose'), fine: Math.round((g('tuning') * 100) / 64), level: g('volume') / 127, pan: g('pan') / 32, muteGroup: g('exclude') };
  });
  return { model: COMMON_MODEL, kind: 'rhythm', name: P.soundName(d), notes, ...extra('kit', d) };
}
export function kitFromCommon(c) {
  const r = emptyReport(), whole = own(c, 'kit', P.KIT_SIZE, r); if (whole) return whole;
  const d = P.initKit(), { set } = paramIO(PARAMS.kit, r), names = OWN.map((s) => s.plain), groups = []; let n = 0;
  for (const x of (c.notes || []).filter((y) => num(y?.note))) {
    if (x.note < 21 || x.note > 108) { r.dropped.push(`Key ${x.note}`); continue; }
    const want = String(x.wave ?? '').replace(/^(rom|sample):/, ''), i = nearestName(want.replace(/_/g, ' '), names), s = (k, v) => set(d, `k${x.note}.1.${k}`, v); n++;
    if (i >= 0) { const to = P.slotOf(OWN[i].program, OWN[i].variation); s('family', to.bank); s('sound', to.slot); if (OWN[i].name !== want) r.approximated.push(`${want} -> ${OWN[i].name}`); } else r.approximated.push(`Key ${x.note}: choose its sound`);
    s('volume', (x.level ?? 1) * 127); s('pan', (x.pan ?? 0) * 32); s('transpose', x.coarse); if (num(x.fine)) s('tuning', (x.fine * 64) / 100);
    if (x.muteGroup) { let k = groups.indexOf(x.muteGroup); if (k < 0) k = groups.push(x.muteGroup) - 1; if (k < 3) s('exclude', k + 1); else r.dropped.push('Mute groups after the third'); }
  }
  if (n) r.mapped.push(`${n} drum key(s): tuning, volume, pan`);
  P.putName(d, 0, plain(c.name)); return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ performance
export function performanceToCommon(d) {
  const { get } = paramIO(PARAMS.performance), mode = d[P.BLOCK + 0x12];
  const parts = upTo(P.TRACKS).filter((n) => P.usesTrack(d, n)).map((n) => {
    const g = (k) => get(d, `t${n + 1}.${k}`), t = P.TRACK + n * P.TRACK_SIZE;
    return { on: g('midi.state') === 4, channel: g('inCh') - 1, bank: g('family'), program: g('sound'), name: P.nameAt(d, t), low: g('keyLow'), high: g('keyHigh'), velLow: g('velLow'), velHigh: g('velHigh'), level: g('volume') / 127, pan: g('pan') / 31, transpose: g('transpose'), fine: g('detune') };
  });
  return { model: COMMON_MODEL, kind: 'performance', name: P.performanceName(d), keyMode: ['single', 'layer', 'split', 'multi'][mode] ?? 'multi', ...(mode === 2 ? { splitPoint: d[0x79] } : {}), parts, ...extra('performance', d, 0x62) };
}
export function performanceFromCommon(c) {
  const r = emptyReport(), whole = own(c, 'performance', P.PERFORMANCE, r); if (whole) return whole;
  const d = P.initPerformance(), { set } = paramIO(PARAMS.performance, r), parts = (c.parts || []).filter((p) => p && p.on !== false); P.namePerformance(d, plain(c.name));
  if (parts.length > P.TRACKS) r.dropped.push(`${parts.length - P.TRACKS} part(s) beyond sixteen`);
  parts.slice(0, P.TRACKS).forEach((p, n) => {
    const s = (k, v) => { if (num(v)) set(d, `t${n + 1}.${k}`, v); };
    if (Number.isInteger(p.channel) && p.channel >= 0) s('inCh', p.channel + 1);
    if (num(p.level)) s('volume', p.level * 127); if (num(p.pan)) s('pan', p.pan * 31);
    s('transpose', p.transpose); s('detune', p.fine); s('keyLow', num(p.low) ? clamp(p.low, 21, 108) : undefined); s('keyHigh', num(p.high) ? clamp(p.high, 21, 108) : undefined); s('velLow', p.velLow); s('velHigh', p.velHigh);
  });
  if (parts.length) { r.mapped.push('Parts: channel, keys, volume, pan, transpose, detune'); r.approximated.push("Sounds left to choose (another instrument's program numbers do not apply)"); }
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ effects: library 1 (reverbs), library 2 (delays and modulation)
const word = (d, i) => (d[0x18 + 2 * i] << 8) | d[0x19 + 2 * i], put = (d, i, v) => { const w = clamp(v, 0, 510); d[0x18 + 2 * i] = w >> 8; d[0x19 + 2 * i] = w & 255; };
const top = (type, i) => effectSetting(type, i)?.options.at(-1)[0] ?? 1;
const kindOf = (type) => (type < 16 ? 'reverb' : type < 20 ? 'delay' : effectKind({ 27: 'Chorus', 28: 'Rotary', 29: 'Rotary', 30: 'Flanger', 31: 'Chorus' }[type] ?? EFFECT_TYPES[type]));
const at = (type, label) => upTo(6).find((i) => effectSetting(type, i)?.label === label) ?? -1;
const PLACES = { reverb: [['time', 'Rev. time'], ['preDelay', 'Delay']], delay: [['time', 'Delay'], ['feedback', 'Feedback gain']], other: [['rate', 'Freq. modul.'], ['depth', 'Depth'], ['feedback', 'Feedback']] };
export function effectToCommon(d, k) {
  const type = P.effectType(d), kind = kindOf(type), e = { type: EFFECT_TYPES[type], level: word(d, 0) / 127 };
  for (const [key, label] of PLACES[kind] ?? PLACES.other) { const i = at(type, label); if (i >= 0) e[key] = Math.min(1, word(d, i) / top(type, i)); }
  if (kind === 'delay') e.time = word(d, 2) / 2500;
  return { model: COMMON_MODEL, kind: 'effect', name: P.nameAt(d, 0), effects: { [['reverb', 'delay'].includes(kind) ? kind : 'modulation']: e }, ...extra(`effect${k + 1}`, d, 0x14) };
}
export function effectFromCommon(c, k) {
  const r = emptyReport(), whole = own(c, `effect${k + 1}`, P.EFFECT, r); if (whole) return whole;
  const d = P.initEffect(k), fx = c.effects || {}, mod = fx.modulation?.type ? fx.modulation : fx.chorus, slot = k ? (fx.delay?.type || !mod?.type ? 'delay' : 'modulation') : 'reverb', e = slot === 'modulation' ? mod : fx[slot];
  P.putName(d, 0, plain(c.name));
  if (e?.type) {
    const want = effectKind(e.type), near = nearestName(e.type, EFFECT_TYPES.slice(16 * k, 16 * k + 16)), type = near >= 0 ? 16 * k + near : slot !== 'modulation' ? 16 * k : { flanger: 22, phaser: 24, rotary: 28 }[want] ?? 20;
    d[0x17] = type; const start = P.effectParams(k)[0]; start.set(d, type); r.approximated.push(`${e.type} -> ${EFFECT_TYPES[type]}`);
    if (num(e.level)) put(d, 0, e.level * 127);
    for (const [key, label] of PLACES[slot] ?? PLACES.other) { const i = at(type, label); if (i >= 0 && num(e[key])) put(d, i, slot === 'delay' && key === 'time' ? Math.min(510, e[key] * 2500) : Math.max(effectSetting(type, i).options[0][0], e[key] * top(type, i))); }
    r.mapped.push('Level and main settings');
  } else r.dropped.push(k ? 'No delay or modulation in it' : 'No reverb in it');
  for (const [key, x] of Object.entries(fx)) if (x?.type && x !== e) r.dropped.push(`Effect: ${key}`);
  return { data: d, report: tidy(r) };
}
