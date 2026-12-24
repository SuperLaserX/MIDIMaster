// Yamaha RM50 voices, kits and MIDI channels <-> the shared model (core/mainlib/common.js).
//
// A voice is two ROM waves, each with its own pitch, envelope and filter. A kit is 49 keys, each playing stored voices: a kit from another
// instrument picks the RM50's own preset voice for each drum, by its name, then by its General MIDI note.
//
// Assumptions: times run evenly from none (0) to longest (63), levels and depths are taken as fractions.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, hashBytes, optionFeatures, placeFeatureReported } from './translate-helpers.js';
import { WAVES, PRESET_VOICES } from './yamaha-rm50-data.js';
import * as F from './yamaha-rm50-format.js';

const FAMILY = 'yamaha-rm50', norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ''), u = (v, max) => Math.max(0, Math.min(1, v / max));
const USABLE = WAVES, PLAIN = { 97: 'noise', 131: 'saw', 130: 'square', 132: 'triangle', 133: 'sine' };
const FEATS = optionFeatures('osc-wave', USABLE.map((n, i) => [i, n]), FAMILY).map((f) => ({ ...f, id: PLAIN[f.value] ?? null }));
const LFO = ['triangle', 'saw-down', 'saw', 'square', 'sine', 'sample-hold'], LFO_FROM = { triangle: 0, 'saw-down': 1, saw: 2, 'saw-up': 2, square: 3, sine: 4, 'sample-hold': 5, random: 5, 'sample-glide': 5 };
const nib = (b) => ((b & 8) ? -(b & 7) : b & 7) / 7, toNib = (x) => { const v = clamp((x ?? 0) * 7, -7, 7); return v < 0 ? 8 | -v : v; };
const exact = (key, d) => { const same = Uint8Array.from(d); if (key !== 'multi') F.setName(key)(same, ''); return { family: FAMILY, model: FAMILY, [key]: toBase64(d), match: hashBytes(same) }; };
function keep(c, key, d, r) {
  if (c.extra?.family !== FAMILY || !c.extra[key]) return false;
  d.set(fromBase64(c.extra[key]).subarray(0, d.length));
  r.mapped.push(`all ${d.length} bytes (the same family)`);
  return true;
}

// ------------------------------------------------------------------ voices
const waveId = (d, n) => { const from = F.sourceOf(d, n), no = d[F.waveAt(n)]; return from ? `rom:${from === 2 ? 'Internal' : 'Card'} wave ${no + 1}` : PLAIN[no] ?? `rom:${WAVES[no] ?? no + 1}`; };
export function voiceToCommon(d) {
  const on = [0, 1].filter((n) => F.sourceOf(d, n) !== 3), at = F.waveAt(on[0] ?? 0), type = d[at + 8] & 7, sens = d[at + 13], dest = d[at + 18] >> 6, depth = u(d[at + 19], 127), bal = (d[5] - 64) / 64;
  return {
    model: COMMON_MODEL, kind: 'patch', name: F.nameOf('voice')(d), voice: { mode: (d[8] >> 6) & 1 ? 'poly' : 'mono' },
    osc: on.map((n) => { const a = F.waveAt(n); return { wave: waveId(d, n), coarse: d[a + 3] - 36 + (d[2] - 64), fine: d[a + 4], level: u(d[a + 1] & 63, 63) }; }),
    mix: { balance: Math.max(-1, Math.min(1, bal)) }, pitch: { lfo1: dest === 2 ? depth : 0, envDepth: (d[at + 20] - 72) / 72, env: { attack: 0, decay: d[at + 21] / 63 } },
    filter: { type: type > 2 ? 'hpf' : 'lpf', slope: type === 2 || type === 4 ? 24 : 12, cutoff: type ? u(d[at + 9], 127) : 1, resonance: type ? u(d[at + 10], 99) : 0, envDepth: type ? (d[at + 11] - 63) / 63 : 0, lfo1: dest === 3 ? depth : 0, env: { attack: 0, decay: d[at + 12] / 63, sustain: 0, release: d[at + 12] / 63 } },
    amp: { level: u(d[0], 127), lfo1: dest === 1 ? depth : 0, pan: 'off', env: { attack: (d[at + 5] & 63) / 63, decay: d[at + 6] / 63, sustain: 0, release: d[at + 7] / 63 } },
    lfo: [{ wave: LFO[(d[at + 15] >> 4) & 7] ?? 'triangle', rate: u(d[at + 16], 99), fade: u(d[at + 17], 99) }],
    velocity: { on: (sens >> 4) !== 0, depths: { amp: nib(sens >> 4), cutoff: nib(d[at + 14] & 15) } }, extra: exact('voice', d),
  };
}
export function voiceFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport(), choices = [];
  if (keep(c, 'voice', d, r)) return { data: d, report: r, choices };
  const on = (c.osc || []).filter((o) => o && o.on !== false), bal = c.mix?.balance ?? 0, a = c.amp || {}, f = c.filter || {}, ph = c.pitch || {}, lfo = c.lfo?.[0], time = (t) => clamp((t ?? 0) * 63, 0, 63);
  const levelOf = (o, i) => o.level ?? (i === 0 ? Math.min(1, 1 - bal) : i === 1 ? Math.min(1, 1 + bal) : 1);
  const two = on.map((o, i) => [o, levelOf(o, i), i]).sort((x, y) => y[1] - x[1]).slice(0, 2).sort((x, y) => x[2] - y[2]);
  if (!two.length) two.push([{ wave: 'saw' }, 1, 0]);
  if (on.length > 2) r.dropped.push(`${on.length - 2} oscillator(s): a voice has two waves`);
  const type = !c.filter || (c.filter.cutoff ?? 1) >= 1 && !c.filter.envDepth && !c.filter.lfo1 ? 0 : (f.type === 'hpf' ? 3 : 1) + ((f.slope ?? 12) >= 24 ? 1 : 0), depths = c.velocity?.depths || {}, to = ph.lfo1 ? 2 : f.lfo1 ? 3 : a.lfo1 ? 1 : 0;
  for (const n of [0, 1]) {
    const w = F.waveAt(n), [o, level] = two[n] ?? [];
    if (!o) { d[w] = 255; d[w + 1] = 63; continue; }
    const id = String(o.wave || 'saw'), name = id.startsWith('rom:') ? id.slice(4) : null, near = name ? nearestName(name, USABLE) : -1;
    d[w + 1] = clamp(level * 63, 0, 63);
    if (near >= 0 && norm(USABLE[near]) === norm(name)) { d[w] = near; r.mapped.push(`Wave ${n + 1}`); } else {
      const all = near >= 0 ? FEATS.map((x) => (x.value === near ? { ...x, id: x.id ?? 'relative' } : x)) : FEATS;
      d[w] = Number(placeFeatureReported(r, choices, `Wave ${n + 1}`, 'osc-wave', id, all, near >= 0 ? all.find((x) => x.value === near).id : 'saw', { apply: (x, v) => { x[w] = Number(v ?? 131); x[w + 1] &= 63; } }) ?? 131);
    }
    const coarse = typeof o.coarse === 'number' ? o.coarse : o.coarse === 'wide+' ? 24 : o.coarse ? -24 : 0, cents = clamp(100 * coarse + (o.fine ?? 0) + 3600, 0, 7200);
    if (typeof o.coarse === 'string') r.approximated.push(`Range ${o.coarse} → two octaves`);
    d[w + 3] = Math.floor(cents / 100); d[w + 4] = cents % 100;
    if (a.env) { d[w + 5] = (d[w + 5] & 64) | time(a.env.attack); d[w + 6] = (a.env.sustain ?? 0) > 0.5 ? 63 : time(a.env.decay); d[w + 7] = time(a.env.release); r.mapped.push('Attack, decay, release'); if ((a.env.sustain ?? 0) > 0) r.approximated.push('Sustain → decay (a voice always decays)'); }
    d[w + 8] = (d[w + 8] & 0xf8) | type;
    if (type) { d[w + 9] = clamp((f.cutoff ?? 1) * 127, 0, 127); d[w + 10] = clamp((f.resonance ?? 0) * 99, 0, 99); d[w + 11] = 63 + clamp((f.envDepth ?? 0) * 63, -63, 63); d[w + 12] = time(f.env?.decay); r.mapped.push('Filter'); }
    if (ph.envDepth) { d[w + 20] = 72 + clamp(ph.envDepth * 72, -72, 72); d[w + 21] = time(ph.env?.decay); r.approximated.push('Pitch envelope'); }
    if (to) { d[w + 18] = (d[w + 18] & 63) | (to << 6); d[w + 19] = clamp(Math.abs([0, a.lfo1, ph.lfo1, f.lfo1][to]) * 127, 0, 127); r.mapped.push('LFO depth'); }
    if (lfo) { d[w + 15] = (d[w + 15] & 15) | ((LFO_FROM[lfo.wave] ?? 0) << 4); d[w + 16] = clamp((lfo.rate ?? 0.5) * 99, 0, 99); d[w + 17] = clamp((lfo.fade ?? 0) * 99, 0, 99); r.mapped.push('LFO'); }
    if (typeof depths.amp === 'number') d[w + 13] = (d[w + 13] & 15) | (toNib(depths.amp) << 4);
    if (typeof depths.cutoff === 'number') d[w + 14] = (d[w + 14] & 0xf0) | toNib(depths.cutoff);
  }
  if (lfo?.wave && LFO_FROM[lfo.wave] === undefined) r.approximated.push(`LFO ${lfo.wave} → triangle`);
  if ([ph.lfo1, f.lfo1, a.lfo1].filter(Boolean).length > 1) r.dropped.push('More than one LFO destination');
  if (f.lfo2 || ph.lfo2 || a.lfo2 || (c.lfo || []).length > 1) r.dropped.push('LFO 2');
  if (f.type && !['lpf', 'hpf'].includes(f.type)) r.approximated.push(`Filter ${f.type} → low pass`);
  if (f.keyTrack) r.dropped.push('Filter key tracking');
  if (a.level !== undefined) d[0] = clamp(a.level * 127, 0, 127);
  if (c.voice?.mode) d[8] = (d[8] & 0xbf) | (c.voice.mode === 'poly' ? 64 : 0);
  if (c.voice?.bendUp !== undefined) r.dropped.push('Pitch bend range (a kit or a MIDI channel has it)');
  if (c.voice?.portamento?.on) r.dropped.push('Portamento (there is none)');
  if (on.some((o) => o.sync)) r.dropped.push('Oscillator sync');
  if (on.some((o) => o.pulseWidth !== undefined || o.pwmDepth)) r.dropped.push('Pulse width');
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring / cross modulation');
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  if (Object.values(c.effects || {}).some((e) => e && e.on !== false && (e.level ?? 1) > 0)) r.dropped.push('Effects (there are none)');
  if (c.name) F.setName('voice')(d, c.name);
  return { data: d, report: tidy(r), choices };
}

// ------------------------------------------------------------------ kits
const nameOfRef = (d, i) => F.presetNames(F.refBank(d, i))?.[F.refNo(d, i)] ?? `${F.BANKS[F.refBank(d, i)]} ${F.refNo(d, i) + 1}`;
export function kitToCommon(d) {
  const notes = Array.from({ length: F.KEYS }, (_, k) => k).filter((k) => F.refBank(d, F.keyAt(k) + 1) < F.OFF).map((k) => {
    const i = F.keyAt(k) + 1, name = nameOfRef(d, i);
    return { note: F.FIRST_KEY + k, wave: `rom:${name}`, name, level: 1 - (d[i] >> 4) / 15, pan: 0 };
  });
  return { model: COMMON_MODEL, kind: 'rhythm', name: F.nameOf('kit')(d), notes, voice: { bendUp: d[10], bendDown: d[10] }, extra: exact('kit', d) };
}
// what a drum of another instrument is, by its name, then by the General MIDI note: a preset voice of the RM50 by its name
const DRUM = [[/open.*(hh|hat)|(hh|hat).*op/i, 'HH RYOp1'], [/ped.*(hh|hat)|(hh|hat).*ped/i, 'HH RYPd1'], [/hat|\bhh/i, 'HH RYCl1'], [/splash/i, 'CS Spls1'], [/china/i, 'CH Chin1'], [/crash/i, 'CR Crsh1'], [/ride.*bell/i, 'RD Bell'], [/ride|cymb/i, 'RD Medi1'], [/side|stick/i, 'SS Dry'], [/rim/i, 'DR Rim1'], [/clap/i, 'PC Clap1'], [/cow/i, 'LP Cow1'], [/cabasa/i, 'LP Caba1'], [/shak|marac/i, 'LP Shak1'], [/tamb/i, 'LP Tamb1'], [/timbal/i, 'LP TimH1'], [/conga/i, 'LP Cong1'], [/bongo/i, 'LP BngHi'], [/agogo/i, 'LP AgoHi'], [/clave/i, 'LP Clave'], [/guiro/i, 'LP Guiro'], [/triang/i, 'LP Trian'], [/whistle/i, 'LP Whist'], [/snap/i, 'PC Snap'], [/block|temple/i, 'LP Tmpl1'], [/tom/i, 'DR Nice2'], [/snare|\bsd|\bsn/i, 'DR HiPop'], [/kick|bass ?dr|\bbd/i, 'DR Pop1']];
const GM = { 35: 'DR Boom', 36: 'DR Pop1', 37: 'SS Dry', 38: 'DR HiPop', 39: 'PC Clap1', 40: 'DR Digit', 41: 'DR Nice4', 42: 'HH RYCl1', 43: 'DR Nice4', 44: 'HH RYPd1', 45: 'DR Nice3', 46: 'HH RYOp1', 47: 'DR Nice2', 48: 'DR Nice2', 49: 'CR Crsh1', 50: 'DR Nice1', 51: 'RD Medi1', 52: 'CH Chin1', 53: 'RD Bell', 54: 'LP Tamb1', 55: 'CS Spls1', 56: 'LP Cow1', 57: 'CR Crsh2', 59: 'RD Medi2', 60: 'LP BngHi', 61: 'LP BngLo', 62: 'LP Mute1', 63: 'LP Cong1', 64: 'LP Tumb1', 65: 'LP TimH1', 66: 'LP TimL1', 67: 'LP AgoHi', 68: 'LP AgoLo', 69: 'LP Caba1', 70: 'LP Shak1', 71: 'LP Whist', 72: 'LP Whist', 73: 'LP Guiro', 74: 'LP Guiro', 75: 'LP Clave', 76: 'LP Tmpl1', 77: 'LP Tmpl2', 80: 'LP Trian', 81: 'LP Trian' };
/** A preset voice by its name; names several banks have (DR Maple) are looked for in the bank of that kind of drum first. */
export function voiceNamed(name, bank = -1) {
  const same = (b) => PRESET_VOICES[b]?.findIndex((n) => norm(n) === norm(name)) ?? -1;
  for (const b of [bank, 0, 1, 2, 3, 4, 5]) { const no = same(b); if (no >= 0) return { bank: b, no, name: PRESET_VOICES[b][no] }; }
  return null;
}
const HOME = { 'DR Pop1': 0, 'DR Boom': 0, 'DR HiPop': 1, 'DR Digit': 1, 'DR Rim1': 1, 'SS Dry': 1 };
export function kitFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (keep(c, 'kit', d, r)) return { data: d, report: r };
  for (let k = 0; k < F.KEYS; k++) { d[F.keyAt(k)] = 0x20; d[F.keyAt(k) + 1] = 0; F.setRef(d, F.keyAt(k) + 1, F.OFF, 0); if (k < F.SECOND) { d[F.secondAt(k)] = 0; F.setRef(d, F.secondAt(k), F.OFF, 0); } }
  let out = 0, off = 0, moved = 0;
  for (const n of c.notes || []) {
    const k = n.note - F.FIRST_KEY, name = String(n.name || n.label || String(n.wave ?? '').replace(/^rom:/, ''));
    if (!(k >= 0 && k < F.KEYS)) { out++; continue; }
    const same = name && voiceNamed(name), like = same ? null : DRUM.find(([re]) => re.test(name))?.[1] ?? GM[n.note], v = same || (like && voiceNamed(like, HOME[like] ?? (/^DR/.test(like) ? 2 : -1)));
    if (!v) { off++; continue; }
    if (!same) r.approximated.push(`${F.noteText(n.note)} ${name} → ${F.BANKS[v.bank]} ${v.name}`);
    d[F.keyAt(k) + 1] = clamp((1 - (n.level ?? 1)) * 15, 0, 15) << 4; F.setRef(d, F.keyAt(k) + 1, v.bank, v.no);
    if (n.pan || (!same && n.coarse)) moved++;
  }
  r.mapped.push('Keys: voice, attenuation');
  if (moved) r.dropped.push(`Pan or tuning of ${moved} note(s) (the voices have them)`);
  if (out) r.dropped.push(`${out} note(s) outside B0 - B4`);
  if (off) r.dropped.push(`${off} instrument(s) with no voice like it`);
  if (Object.values(c.effects || {}).some((e) => e && e.on !== false && (e.level ?? 1) > 0)) r.dropped.push('Effects (there are none)');
  if (c.name) F.setName('kit')(d, c.name);
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ MIDI channels
export function multiToCommon(d) {
  return {
    model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', name: 'MIDI channels',
    parts: Array.from({ length: F.CHANNELS }, (_, c) => {
      const a = F.channelAt(c), mode = F.modeOf(d, c), kit = mode === 0, bank = kit ? d[a + 4] >> 6 : F.refBank(d, a + 1), no = kit ? d[a + 4] & 63 : F.refNo(d, a + 1), name = kit ? (bank ? '' : F.kitChoices(null, 0)[no][1].replace(/^\d+ /, '')) : F.presetNames(bank)?.[no];
      return { on: mode !== 2, channel: c, program: no, bank: kit ? `Kits ${F.KIT_BANKS[bank]?.[1] ?? bank}` : F.BANKS[bank] ?? '', ...(name ? { name } : {}), level: kit ? 1 : 1 - (d[a + 1] >> 4) / 15, transpose: 0, fine: 0, ...(kit ? { rhythm: true } : { bendUp: d[a + 3] & 63 }) };
    }),
    extra: exact('multi', d),
  };
}
export function multiFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (keep(c, 'multi', d, r)) return { data: d, report: r };
  const parts = (c.parts || []).filter((p) => p && p.on !== false), at = new Array(F.CHANNELS).fill(null);
  let moved = 0, other = 0;
  for (const p of parts) {
    const own = Number.isInteger(p.channel) && p.channel >= 0 && p.channel < F.CHANNELS, n = own && !at[p.channel] ? p.channel : at.indexOf(null);
    if (n < 0) { r.dropped.push('Parts beyond 16'); break; }
    if (own && n !== p.channel) moved++;
    at[n] = p;
  }
  at.forEach((p, n) => {
    const a = F.channelAt(n);
    if (!p) { d[a + 3] = (d[a + 3] & 63) | 128; return; }
    if (p.rhythm) { d[a + 3] &= 63; const no = F.kitChoices(null, 0).findIndex(([, t]) => norm(t.replace(/^\d+ /, '')) === norm(p.name)); if (no < 0) other++; d[a + 4] = no < 0 ? 0 : no; return; }
    const v = voiceNamed(p.name ?? '');
    if (!v) other++;
    d[a + 3] = (d[a + 3] & 63) | 64; d[a + 1] = clamp((1 - (p.level ?? 1)) * 15, 0, 15) << 4; F.setRef(d, a + 1, v?.bank ?? F.INTERNAL, v?.no ?? 0);
  });
  if (moved) r.approximated.push(`${moved} part(s) on another channel (each part plays its own channel)`);
  if (parts.length) r.mapped.push('Parts: on, volume');
  if (other) r.approximated.push(`${other} part sound(s) left to choose`);
  if (parts.some((p) => p.transpose || Math.round(p.fine ?? 0))) r.dropped.push('Part tuning');
  if (parts.some((p) => typeof p.pan === 'number' && p.pan)) r.dropped.push('Part pan (the voices have it)');
  if (parts.some((p) => p.low > 0 || (p.high !== undefined && p.high < 127))) r.dropped.push('Key ranges (parts play the whole keyboard)');
  if (c.tempo) r.dropped.push('Tempo and arpeggio');
  if (Object.values(c.effects || {}).some((e) => e && e.on !== false && (e.level ?? 1) > 0)) r.dropped.push('Effects (there are none)');
  return { data: d, report: tidy(r) };
}
