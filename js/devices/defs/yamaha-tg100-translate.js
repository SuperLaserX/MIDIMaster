// Yamaha TG100: Head Library translators (intdocs/HEAD_LIBRARY.md): a voice (one or two sample waves), the 16 parts as a
// multi-part performance, the notes of the drum part. The TG100 has no filter.
//
// Assumptions: the EG offsets run evenly from slow to fast, and an offset of 0 is a middling time of another unit's envelope.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, hashBytes, optionFeatures, placeFeatureReported } from './translate-helpers.js';
import * as T from './yamaha-tg100-common.js';

const FAMILY = 'yamaha-tg100';
const num = (v) => typeof v === 'number' && !Number.isNaN(v);
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const exact = (key, d) => ({ family: FAMILY, model: FAMILY, [key]: toBase64(d) });
function keep(c, key, d, r) {
  if (c.extra?.family !== FAMILY || !c.extra[key]) return false;
  const src = fromBase64(c.extra[key]);
  if (src.length !== d.length) return false;
  d.set(src); r.mapped.push(`all ${d.length} bytes (the same unit)`);
  return true;
}

// ------------------------------------------------------------------ voices
const NAMES = T.WAVES.map((n) => n.replace('+', '').replace(/ +/g, ' ')), SAW = T.WAVES.indexOf('+Saw   Ld');
const PLAIN = { [T.WAVES.indexOf('+SquareLd')]: 'square', [SAW]: 'saw' };
const FEATS = optionFeatures('osc-wave', NAMES.map((n, i) => [i, n]), FAMILY).map((f) => ({ ...f, id: PLAIN[f.value] ?? null }));
const get2 = (d, at) => d[at] * 16 + d[at + 1];
const slow = (v) => 0.5 - (v - 64) / 30, offset = (t) => 64 + clamp((0.5 - t) * 30, -15, 15);

export function voiceToCommon(d) {
  const on = d[0] ? [0, 1] : [0], max = Math.max(1, ...on.map((e) => d[1 + e])), main = on.length > 1 && d[2] > d[1] ? 1 : 0, g = (a) => d[T.ELEMENT_AT[main] + a];
  return {
    model: COMMON_MODEL, kind: 'patch', name: T.nameOf(d),
    voice: { portamento: { time: d[5] / 127 } },
    osc: on.map((e) => { const w = get2(d, T.ELEMENT_AT[e]); return { wave: PLAIN[w] || `rom:${NAMES[w] || w}`, coarse: d[0x0c + e] - 64, fine: d[3 + e] - 64, level: d[1 + e] / max }; }),
    pitch: { lfo1: Math.min(7, g(0x14)) / 7 },
    amp: { level: max / 127, lfo1: g(0x15) / 7, env: { attack: slow(g(2)), decay: 0.5, sustain: 1, release: slow(g(3)) } },
    lfo: [{ wave: g(0x16) ? 'sample-hold' : 'triangle', rate: g(0x11) / 7, fade: g(0x12) / 127 }],
    extra: { ...exact('voice', d), match: hashBytes(Uint8Array.from([...d.slice(0, T.NAME_AT), ...d.slice(T.NAME_AT + T.NAME_LENGTH)])) },
  };
}
export function voiceFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport(), choices = [];
  if (keep(c, 'voice', d, r)) return { data: d, report: r, choices };
  const a = c.amp || {}, f = c.filter || {}, ph = c.pitch || {}, lfo = c.lfo?.[0], bal = c.mix?.balance ?? 0, start = T.voiceInit();
  const all = (c.osc || []).filter((o) => o && o.on !== false), osc = (all.length ? all : [{ wave: 'saw' }]).slice(0, 2);
  if (all.length > 2) r.dropped.push(`${all.length - 2} oscillator(s): a voice has two elements`);
  d[0] = osc.length - 1;
  osc.forEach((o, e) => {
    const at = T.ELEMENT_AT[e], set = (k, x) => { d[at + k] = x; }, first = !e, label = `Element ${e + 1} wave`;
    d.set(start.slice(at, at + T.ELEMENT_SIZE), at);
    const put = (x, i) => { x[at] = i >> 4; x[at + 1] = i & 15; };
    const id = String(o.wave || 'saw'), name = id.startsWith('rom:') ? id.slice(4) : null, near = name ? nearestName(name, NAMES) : -1;
    if (near >= 0 && norm(NAMES[near]) === norm(name)) { put(d, near); r.mapped.push(label); } else {
      const feats = near >= 0 ? FEATS.map((x) => (x.value === near ? { ...x, id: x.id ?? 'relative' } : x)) : FEATS;
      put(d, Number(placeFeatureReported(r, choices, label, 'osc-wave', id, feats, near >= 0 ? feats.find((x) => x.value === near).id : 'saw', { apply: (x, w) => put(x, Number(w ?? SAW)) })));
    }
    const shift = num(o.coarse) ? o.coarse : o.coarse === 'wide+' ? 24 : o.coarse ? -24 : 0;
    d[0x0c + e] = 64 + clamp(shift, -24, 24); if (Math.abs(shift) > 24) r.approximated.push(`Element ${e + 1} range ${shift} → ±24 semitones`);
    d[3 + e] = 64 + clamp(o.fine ?? 0, -32, 31);
    d[1 + e] = clamp((o.level ?? (e ? Math.min(1, 1 + bal) : Math.min(1, 1 - bal))) * (a.level ?? 1) * 127, 0, 127);
    if (a.env) { set(2, offset(a.env.attack ?? 0.5)); set(3, offset(a.env.release ?? 0.5)); if (first) { r.approximated.push('Amplitude envelope → faster or slower attack and release of the wave'); } }
    if (lfo) { set(0x11, clamp((lfo.rate ?? 0.5) * 7, 0, 7)); set(0x12, clamp((lfo.fade ?? 0) * 127, 0, 127)); set(0x16, ['sample-hold', 'random', 'sample-glide'].includes(lfo.wave) ? 1 : 0); if (first) { r.mapped.push('LFO'); if (lfo.wave && !['triangle', 'sample-hold'].includes(lfo.wave)) r.approximated.push(`LFO ${lfo.wave} → ${d[at + 0x16] ? 'sample & hold' : 'triangle'}`); } }
    if (num(ph.lfo1)) set(0x14, clamp(Math.abs(ph.lfo1) * 7, 0, 7));
    if (num(a.lfo1)) set(0x15, clamp(Math.abs(a.lfo1) * 7, 0, 7));
    if (ph.envDepth) { [ph.env?.attack, ph.env?.decay].forEach((t, i) => set(0x1a + i, clamp((1 - (t ?? 0)) * 63, 0, 63))); set(0x1f, 64 + clamp(ph.envDepth * 63, -63, 63)); set(0x17, 2); if (first) r.approximated.push('Pitch envelope'); }
  });
  if (num(ph.lfo1)) r.mapped.push('Pitch LFO depth');
  if (num(a.lfo1)) r.mapped.push('Amplitude LFO depth');
  if (num(c.voice?.portamento?.time)) { d[5] = clamp(c.voice.portamento.time * 127, 0, 127); r.mapped.push('Portamento time'); }
  if (f.lfo2 || ph.lfo2 || a.lfo2 || (c.lfo || []).length > 1) r.dropped.push('LFO 2');
  if (c.filter && (f.cutoff !== undefined || f.envDepth)) r.dropped.push('Filter (the TG100 has none)');
  if (c.voice?.mode && c.voice.mode !== 'poly') r.dropped.push('Mono (a setting of the part)');
  if (c.voice?.bendUp !== undefined) r.dropped.push('Pitch bend range (a setting of the part)');
  if (osc.some((o) => o.sync)) r.dropped.push('Oscillator sync');
  if (osc.some((o) => o.pulseWidth !== undefined || o.pwmDepth)) r.dropped.push('Pulse width');
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring / cross modulation');
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  for (const [slot, e] of Object.entries(c.effects || {})) if (e && e.on !== false && (e.level ?? 1)) r.dropped.push(`Effect ${e.type || slot} (the TG100 has one reverb for all parts: System page)`);
  if (c.name) T.setName(d, c.name);
  return { data: d, report: tidy(r), choices };
}

// ------------------------------------------------------------------ parts
export function partsToCommon(d) {
  const parts = Array.from({ length: T.PARTS }, (_, p) => {
    const g = (a) => d[p * T.PART_SIZE + a];
    return {
      label: T.partLabel(p), on: g(2) < T.OFF, channel: g(2) < T.OFF ? g(2) : null, name: T.voiceName(p, g(0), g(1)), program: { bank: g(0), number: g(1) },
      level: g(7) / 127, pan: g(9) === 8 ? null : T.panValue(g(9)), transpose: g(6) - 64, fine: get2(d, p * T.PART_SIZE + 4) - 128, low: g(10), high: g(11), rhythm: p === 9,
      sends: { reverb: g(12) / 8 }, modify: { attack: (g(16) - 64) / 7, release: (g(17) - 64) / 7 },
    };
  });
  return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts, extra: { ...exact('parts', d), match: hashBytes(d) } };
}
export function partsFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (keep(c, 'parts', d, r)) return { data: d, report: r };
  const parts = (c.parts || []).filter(Boolean), rhythm = parts.find((p) => p.rhythm);
  // a rhythm part goes to part 10, the first others to the other parts in order
  const free = Array.from({ length: T.PARTS }, (_, i) => i).filter((i) => i !== 9), place = rhythm ? [[9, rhythm]] : [];
  parts.filter((p) => p !== rhythm).forEach((p, i) => { if (free[i] === undefined) r.dropped.push(`Part ${parts.indexOf(p) + 1} (${free.length} parts and one for drums at most)`); else place.push([free[i], p]); });
  for (const [i, p] of place) {
    const o = i * T.PART_SIZE, name = T.partLabel(i);
    const set = (a, v, lo = 0, hi = 127, what = null) => { if (!num(v)) return; d[o + a] = clamp(v, lo, hi); if (what) r.mapped.push(`${name} ${what}`); };
    if (num(p.channel)) set(2, p.channel & 15, 0, 15, 'channel');
    if (p.on === false) set(2, T.OFF, 0, T.OFF, 'off');
    if (num(p.level)) set(7, p.level * 127, 0, 127, 'level');
    if (num(p.pan)) set(9, T.panByte(p.pan), 0, 15, 'pan');
    if (num(p.transpose)) { set(6, 64 + p.transpose, 0x28, 0x58, 'note shift'); if (Math.abs(p.transpose) > 24) r.approximated.push(`${name} transpose ${p.transpose} → ±24 (the note shift's range)`); }
    if (num(p.fine)) { const v = clamp(128 + p.fine, 0x1c, 0xe4); d[o + 4] = v >> 4; d[o + 5] = v & 15; }
    set(10, p.low, 0, 127, 'note limits');
    set(11, p.high);
    if (num(p.sends?.reverb)) set(12, p.sends.reverb * 8, 0, 8, 'reverb send');
    if (num(p.sends?.chorus) && p.sends.chorus > 0) r.dropped.push(`${name} chorus send (the TG100 has a reverb only)`);
    if (num(p.modify?.attack)) set(16, 64 + p.modify.attack * 7, 0x39, 0x47);
    if (num(p.modify?.release)) set(17, 64 + p.modify.release * 7, 0x39, 0x47);
  }
  if (place.length) r.approximated.push('Part voices left as they were (another model\'s program numbers do not apply to the TG100)');
  if (c.arpeggio?.on) r.dropped.push('Arpeggio (the TG100 has none)');
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the notes of the drum part
export function drumsToCommon(d, ctx) {
  const pgm = ctx?.data?.parts?.[9 * T.PART_SIZE + 1] ?? 0;
  return {
    model: COMMON_MODEL, kind: 'rhythm', name: T.voiceName(9, 0, pgm) || 'Drum kit',
    notes: T.kitNotes(pgm).map(([note, name]) => { const o = T.drumAt(note, 0); return { note, name, wave: `rom:${name}`, level: d[o] / 127, pan: T.panValue(d[o + 1]), sends: { reverb: d[o + 2] / 8 } }; }),
    extra: { ...exact('drums', d), match: hashBytes(d) },
  };
}
export function drumsFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (keep(c, 'drums', d, r)) return { data: d, report: r };
  let out = 0;
  for (const n of c.notes || []) {
    if (!(n.note >= T.NOTE_LOW && n.note < T.NOTE_LOW + T.NOTES)) { out++; continue; }
    const o = T.drumAt(n.note, 0);
    if (num(n.level)) d[o] = clamp(n.level * 127, 0, 127);
    if (num(n.pan)) d[o + 1] = T.panByte(n.pan);
    if (num(n.sends?.reverb)) d[o + 2] = clamp(n.sends.reverb * 8, 0, 8);
  }
  r.mapped.push('Notes: level, pan, reverb');
  r.approximated.push('The instruments stay those of the kit that part 10 plays');
  if (out) r.dropped.push(`${out} note(s) outside ${T.noteText(T.NOTE_LOW)} - ${T.noteText(T.NOTE_LOW + T.NOTES - 1)}`);
  return { data: d, report: tidy(r) };
}
