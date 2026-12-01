// Yamaha EX family voice <-> the shared synth model (core/mainlib/common.js).
//
// A normal voice is up to four elements (AWM samples here; VL / AN / FDSP voices keep their engine data for later
// stages) over a common block. The shared model reads: the voice name, volume, portamento and mono/poly, the pitch
// bend range, the elements that are on as oscillators (wave `ex-wave:<bank>-<number>`, coarse / fine, level, pan),
// element 1's filter 1 (cutoff, resonance-like gain) and its amplitude EG rates as attack / decay / sustain / release.
// The whole voice is kept in `extra` (family "yamaha-ex"), so EX5, EX5R and EX7 share voices exactly.

import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { COMMON, ELEMENT, ELEMENTS, VOICE_SIZE, initVoice, voiceName, setVoiceName, elementOn, voiceType } from './yamaha-ex-voice.js';
import { KEYS, KEY_COUNT, DRUM_SIZE, initDrum, initDrumKey } from './yamaha-ex-drum.js';
import { PARTS, PERF_SIZE, initPerf, partGet, partSet } from './yamaha-ex-perf.js';

const FAMILY = 'yamaha-ex';
// element byte offsets (Table 12, checked by the parameter sweep: yamaha-ex-awm-map.js)
export const EL = { bank: 0, volume: 1, wave: 2, pan: 4, fine: 6, coarse: 7, aegAR: 50, aegD1R: 51, aegD1L: 52, aegRR: 57, fc: 90, gain: 91 };
const el = (e) => COMMON + e * ELEMENT;
const rate = (v) => unit(v & 0x7f); // EX EG rates: 0 slow .. 127 fast
const time = (v) => 1 - rate(v);

export function toCommon(d) {
  const osc = [];
  for (let e = 0; e < ELEMENTS; e++) {
    if (!elementOn(d, e)) continue;
    const b = el(e);
    osc.push({
      wave: `ex-wave:${d[b + EL.bank] >> 6}-${(d[b + EL.wave] << 8) | d[b + EL.wave + 1]}`,
      coarse: (d[b + EL.coarse] & 0x7f) - 64, fine: Math.round(((d[b + EL.fine] & 0x7f) - 64) * 100 / 64),
      level: unit(d[b + EL.volume]), pan: ((d[b + EL.pan] & 0x7f) - 64) / 63,
    });
  }
  const b1 = el(Math.max(0, [0, 1, 2, 3].find((e) => elementOn(d, e)) ?? 0));
  return {
    model: COMMON_MODEL, kind: 'patch', name: voiceName(d),
    voice: {
      mode: (d[136] >> 4) & 1 ? 'poly' : 'mono',
      portamento: { on: !!(d[136] & 1), time: unit(d[137]) },
      bendUp: d[212] - 64, bendDown: d[213] - 64,
    },
    osc,
    filter: { type: 'lpf', cutoff: unit(d[b1 + EL.fc], 255) },
    amp: {
      level: unit(d[13]),
      env: { attack: time(d[b1 + EL.aegAR]), decay: time(d[b1 + EL.aegD1R]), sustain: unit(d[b1 + EL.aegD1L], 255), release: time(d[b1 + EL.aegRR]) },
    },
    extra: { family: FAMILY, model: 'yamaha-ex5', voice: toBase64(d), type: voiceType(d), match: hashBytes(d.subarray(12)) },
  };
}

export function fromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.voice) {
    const src = fromBase64(c.extra.voice);
    const d = initVoice();
    d.set(src.subarray(0, VOICE_SIZE));
    r.mapped.push('the whole voice (same family)');
    return { data: d, report: r };
  }
  const d = base && base.length === VOICE_SIZE ? Uint8Array.from(base) : initVoice();
  setVoiceName(d, c?.name ?? '');
  r.mapped.push('name');
  if (c?.amp?.level !== undefined) { d[13] = fromUnit(c.amp.level); r.mapped.push('volume'); }
  const v = c?.voice || {};
  if (v.mode) { d[136] = (d[136] & ~0x10) | (v.mode === 'poly' ? 0x10 : 0); r.mapped.push('mono/poly'); }
  if (v.portamento) { d[136] = (d[136] & ~1) | (v.portamento.on ? 1 : 0); d[137] = fromUnit(v.portamento.time ?? 0); r.mapped.push('portamento'); }
  if (Number.isFinite(v.bendUp)) { d[212] = Math.max(0x10, Math.min(0x58, 64 + Math.round(v.bendUp))); r.mapped.push('bend up'); }
  if (Number.isFinite(v.bendDown)) { d[213] = Math.max(0x10, Math.min(0x58, 64 + Math.round(v.bendDown))); r.mapped.push('bend down'); }
  const b = el(0);
  const env = c?.amp?.env;
  if (env) {
    const toRate = (t) => fromUnit(1 - (t ?? 0));
    d[b + EL.aegAR] = (d[b + EL.aegAR] & 0x80) | toRate(env.attack);
    d[b + EL.aegD1R] = toRate(env.decay);
    d[b + EL.aegD1L] = fromUnit(env.sustain ?? 1, 255);
    d[b + EL.aegRR] = (d[b + EL.aegRR] & 0x80) | toRate(env.release);
    r.approximated.push('amplitude envelope (element 1 EG rates)');
  }
  if (c?.filter?.cutoff !== undefined) { d[b + EL.fc] = fromUnit(c.filter.cutoff, 255); r.approximated.push('filter cutoff (element 1, filter 1)'); }
  if (c?.osc?.length) r.dropped.push('oscillator waves (the waves of another instrument have no EX wave): element 1 keeps its wave');
  for (const k of ['lfo', 'effects', 'mix', 'pitch']) if (c?.[k]) r.dropped.push(k);
  return { data: d, report: tidy(r) };
}

// ---------------------------------------------------------------- drum voices (yamaha-ex-drum.js)
// The shared model's rhythm kind: one note per drum key in use (note, sample `ex-sample:<bank>-<number>`, coarse /
// fine, level, pan, alternate group as the mute group, filter 1 cutoff); the whole voice in `extra`.
const DK = { bank: 0, level: 1, wave: 2, pan: 4, fine: 6, coarse: 7, note: 9, alt: 67, fc: 90 };

export function drumToCommon(d) {
  const notes = [];
  for (let k = 0; k < Math.min(KEYS, d[KEY_COUNT]); k++) {
    const b = el(k);
    notes.push({
      note: d[b + DK.note] & 0x7f, wave: `ex-sample:${(d[b + DK.bank] >> 5) & 3}-${(d[b + DK.wave] << 8) | d[b + DK.wave + 1]}`,
      coarse: (d[b + DK.coarse] & 0x7f) - 64, fine: Math.round(((d[b + DK.fine] & 0x7f) - 64) * 100 / 64),
      level: unit(d[b + DK.level] & 0x7f), pan: ((d[b + DK.pan] & 0x7f) - 64) / 63, muteGroup: d[b + DK.alt] & 0x7f,
      filter: { type: 'lpf', cutoff: unit(d[b + DK.fc], 255) },
    });
  }
  return {
    model: COMMON_MODEL, kind: 'rhythm', name: voiceName(d), notes, amp: { level: unit(d[13]) },
    extra: { family: FAMILY, model: 'yamaha-ex5', drum: toBase64(d), match: hashBytes(d.subarray(12)) },
  };
}

export function drumFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.drum) {
    const d = initDrum();
    d.set(fromBase64(c.extra.drum).subarray(0, DRUM_SIZE));
    r.mapped.push('the whole drum voice (same family)');
    return { data: d, report: r };
  }
  const d = base && base.length === DRUM_SIZE ? Uint8Array.from(base) : initDrum();
  setVoiceName(d, c?.name ?? '');
  r.mapped.push('name');
  if (c?.amp?.level !== undefined) { d[13] = fromUnit(c.amp.level); r.mapped.push('volume'); }
  const notes = (c?.notes || []).filter((x) => x && typeof x.note === 'number').slice(0, KEYS);
  if ((c?.notes || []).length > KEYS) r.dropped.push(`keys beyond ${KEYS}`);
  if (notes.length) {
    const key = initDrumKey();
    notes.forEach((nt, k) => {
      const b = el(k);
      if (k >= d[KEY_COUNT]) d.set(key, b);
      d[b + DK.note] = nt.note & 0x7f;
      if (typeof nt.coarse === 'number') d[b + DK.coarse] = Math.max(0, Math.min(127, 64 + Math.round(nt.coarse)));
      if (typeof nt.fine === 'number') d[b + DK.fine] = Math.max(0, Math.min(127, 64 + Math.round(nt.fine * 64 / 100)));
      if (nt.level !== undefined) d[b + DK.level] = fromUnit(nt.level);
      if (typeof nt.pan === 'number') d[b + DK.pan] = (d[b + DK.pan] & 0x80) | Math.max(1, Math.min(127, Math.round(64 + nt.pan * 63)));
      if (typeof nt.muteGroup === 'number') d[b + DK.alt] = nt.muteGroup & 0x7f;
      if (nt.filter?.cutoff !== undefined) d[b + DK.fc] = fromUnit(nt.filter.cutoff, 255);
    });
    d[KEY_COUNT] = notes.length;
    r.mapped.push(`${notes.length} drum key(s): note, tuning, level, pan, alternate group`);
    r.dropped.push('the samples (another instrument has no EX samples): each key keeps its sample');
  }
  return { data: d, report: tidy(r) };
}

// ---------------------------------------------------------------- performances (yamaha-ex-perf.js)
// The shared model's performance kind: 16 parts with their receive switch, MIDI channel, voice (bank select MSB /
// LSB, program), volume, pan, transpose, note and velocity limits, layer switch; the whole performance in `extra`.
export function perfToCommon(d) {
  const g = (p, n) => partGet(d, p, n);
  const parts = Array.from({ length: PARTS }, (_, p) => ({
    on: !!g(p, 0x6b), channel: g(p, 0x6d), layer: !!g(p, 0x6a),
    program: { msb: g(p, 0x00), lsb: g(p, 0x01), number: g(p, 0x02) },
    level: unit(g(p, 0x07)), pan: (g(p, 0x08) - 64) / 63, transpose: g(p, 0x6e) - 64,
    low: g(p, 0x6f), high: g(p, 0x70), velLow: g(p, 0x71), velHigh: g(p, 0x72),
  }));
  return {
    model: COMMON_MODEL, kind: 'performance', name: perfNameOf(d), keyMode: 'multi', parts, amp: { level: unit(d[13]) },
    extra: { family: FAMILY, model: 'yamaha-ex5', performance: toBase64(d), match: hashBytes(d.subarray(12)) },
  };
}

export function perfFromCommon(c, base) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.performance) {
    const d = initPerf();
    d.set(fromBase64(c.extra.performance).subarray(0, PERF_SIZE));
    r.mapped.push('the whole performance (same family)');
    return { data: d, report: r };
  }
  const d = base && base.length === PERF_SIZE ? Uint8Array.from(base) : initPerf();
  const name = String(c?.name ?? '');
  for (let i = 0; i < 12; i++) { const ch = name.charCodeAt(i); d[i] = ch >= 32 && ch <= 126 ? ch : 32; }
  r.mapped.push('name');
  if (c?.amp?.level !== undefined) { d[13] = fromUnit(c.amp.level); r.mapped.push('total volume'); }
  const parts = (c?.parts || []).filter(Boolean);
  if (parts.length > PARTS) r.dropped.push(`parts beyond ${PARTS}`);
  parts.slice(0, PARTS).forEach((pt, p) => {
    const s = (n, v) => partSet(d, p, n, Math.round(v));
    s(0x6b, pt.on === false ? 0 : 1);
    if (typeof pt.channel === 'number') s(0x6d, pt.channel & 15);
    if (pt.level !== undefined) s(0x07, fromUnit(pt.level));
    if (typeof pt.pan === 'number') s(0x08, Math.max(1, Math.min(127, 64 + pt.pan * 63)));
    if (typeof pt.transpose === 'number') s(0x6e, Math.max(40, Math.min(88, 64 + pt.transpose)));
    if (typeof pt.low === 'number') s(0x6f, pt.low);
    if (typeof pt.high === 'number') s(0x70, pt.high);
    if (typeof pt.velLow === 'number') s(0x71, Math.max(1, pt.velLow));
    if (typeof pt.velHigh === 'number') s(0x72, Math.max(1, pt.velHigh));
    if (typeof pt.layer === 'boolean') s(0x6a, pt.layer ? 1 : 0);
  });
  if (parts.length) {
    r.mapped.push(`${Math.min(parts.length, PARTS)} part(s): receive, channel, volume, pan, transpose, note and velocity limits`);
    r.approximated.push('Part voices left to choose (the program numbers of another model do not apply to the EX5)');
  }
  if (c?.arpeggio?.on) r.dropped.push('arpeggio settings of another model');
  return { data: d, report: tidy(r) };
}
const perfNameOf = (d) => String.fromCharCode(...Array.from(d.subarray(0, 12), (x) => ((x & 0x7f) < 32 ? 32 : x & 0x7f))).trimEnd();
