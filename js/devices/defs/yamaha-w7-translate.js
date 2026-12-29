// Yamaha W7 voices, drum voices, tones and songs' multis <-> the shared model (core/mainlib/common.js).
//
// A tone is a TG500 voice without its effects and controllers: it goes through the TG500's translator. A voice plays up to four
// tones by number and holds only amounts added to them: its tones go over by name, another instrument's envelopes and filter
// become such amounts, which is a rough likeness. Only the preset tones have names that are known without the unit.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, hashBytes, effectKind, optionFeatures, placeFeatureReported } from './translate-helpers.js';
import * as D from './yamaha-w7-data.js';
import * as TR from './yamaha-tg500-translate.js';
import * as T from './yamaha-tg500-format.js';
import * as F from './yamaha-w7-format.js';

const FAMILY = 'yamaha-w7', TONE_AT = 0x31;
const u = (v, max) => Math.max(0, Math.min(1, v / max)), norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const pan = (v) => ((v & 63) - 32) / 31, signed = (v) => (v > 127 ? v - 256 : v), seven = (v) => ((v & 127) ^ 64) - 64;
const PRESET = [[3, D.PRESET_TONES_1], [4, D.PRESET_TONES_2]].flatMap(([bank, l]) => l.map((name, no) => ({ bank, no, name })));
const tone2 = (name) => { const i = D.PRESET_TONES_2.indexOf(name); return { bank: 4, no: i, name }; };
const PLAIN = { Saw1: 'saw', Squ: 'square', Noise: 'noise' }; // the preset tones that are a plain wave
const NAMES = PRESET.map((t) => t.name), FEATS = optionFeatures('osc-wave', PRESET.map((t, i) => [i, t.name]), FAMILY).map((f) => ({ ...f, id: (PRESET[f.value].bank === 4 && PLAIN[PRESET[f.value].name]) || null }));
const SAW = PRESET.findIndex((t) => t.name === 'Saw1');

const exact = (key, d) => { const unnamed = Uint8Array.from(d); unnamed.fill(0, 0, F.NAME_LEN); return { family: FAMILY, model: FAMILY, [key]: toBase64(d), match: hashBytes(unnamed) }; };
function keep(c, key, d, r) {
  if (c.extra?.family !== FAMILY || !c.extra[key]) return false;
  const own = fromBase64(c.extra[key]);
  if (own.length !== d.length) return false;
  d.set(own); r.mapped.push(`all ${d.length} bytes (another W5 or W7)`);
  return true;
}

// ------------------------------------------------------------------ effects
const KIND = [[/Reverb|Early|Gate/, 'reverb'], [/Delay|Echo/, 'delay'], [/Flanger/, 'flanger'], [/Chorus|Symphonic/, 'chorus'], [/Phaser/, 'phaser'], [/Dist/, 'distortion'], [/Pitch/, 'pitch'], [/Rotary|Pan/, 'rotary'], [/EQ/, 'eq'], [/Exciter/, 'exciter'], [/Wah/, 'wah']];
const kindsOf = (name) => name.split(/ → | \+ /).map((w) => KIND.find(([re]) => re.test(w))?.[1]).filter(Boolean), slotOf = (k) => (k === 'reverb' || k === 'delay' ? k : 'modulation');
const INSERTED = { reverb: 25, delay: 17, chorus: 2, flanger: 4, phaser: 7, distortion: 13, overdrive: 13, pitch: 10, rotary: 9, exciter: 12, wah: 15, eq: 1 };
const wanted = (fx) => Object.entries(fx || {}).filter(([, e]) => e && e.on !== false && (e.level ?? 1) > 0).map(([slot, e]) => ({ name: String(e.type || slot), level: e.level ?? 0.5, kind: slot === 'reverb' || slot === 'delay' ? slot : effectKind(e.type || '') || 'chorus' }));
const ownType = (fx, w) => F.EFFECTS[fx].types.findIndex(([n]) => norm(n) === norm(w.name)) + 1;
function insertedOf(d, on) {
  const name = F.EFFECTS[0].types[d[F.INSERT_TYPE] - 1]?.[0], out = {};
  if (on && name) for (const k of kindsOf(name)) out[slotOf(k)] ??= { type: slotOf(k) === k ? name : k, level: 0.5 };
  return out;
}
/** The voice's insertion effect: the one that is not a reverb first, because the song's effects have reverbs of their own. */
function putInserted(fx, d, r) {
  const want = wanted(fx), w = want.find((x) => x.kind !== 'reverb') ?? want[0];
  if (!w) return false;
  const own = ownType(0, w), t = own || INSERTED[w.kind];
  if (!t) { r.dropped.push(`Effect ${w.name}`); return false; }
  d[F.INSERT_TYPE] = t; F.effectStart(d, 0);
  if (own) r.mapped.push(`Effect ${w.name}`); else r.approximated.push(`Effect ${w.name} → ${F.EFFECTS[0].types[t - 1][0]}`);
  for (const x of want) if (x !== w) r.dropped.push(`Effect ${x.name} (a voice has one; the song's effects 1 - 3 are on the Song page)`);
  return true;
}

// ------------------------------------------------------------------ tones: through the TG500
const asVoice = (d) => { const x = T.voiceInit(); x.set(d.subarray(0, x.length - TONE_AT), TONE_AT); x[0x57] &= 3; x[0x58] += 1; return T.setName(x, F.nameOf(d)); }; // its waves count from 1
const waves = D.WAVES;
export function toneToCommon(d) {
  const c = TR.voiceToCommon(asVoice(d)), name = waves[d[0x26] & 3]?.[d[0x27]];
  c.name = F.nameOf(d); c.effects = {}; c.extra = exact('tone', d);
  c.osc[0].wave = `rom:${name || `Wave ${(d[0x26] & 3) + 1}-${d[0x27]}`}`;
  return c;
}
export function toneFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (keep(c, 'tone', d, r)) return { data: d, report: r };
  const out = TR.voiceFromCommon({ ...c, extra: null, effects: {} }, asVoice(d)), from = d.slice(0x26, 0x28);
  d.set(out.data.subarray(TONE_AT, TONE_AT + F.SIZE.tone)); d.fill(0, 8, 0x24); d.set(from, 0x26);
  // the wave by its name: of the names that are known here, one of the preset tones that plays it
  const o = (c.osc || []).find((x) => x && x.on !== false), want = String(o?.wave ?? '').replace(/^rom:/, ''), all = waves.flatMap((l, bank) => l.map((name, no) => ({ bank, no, name }))).filter((w) => w.name), i = want ? nearestName(want, all.map((w) => w.name)) : -1;
  const rep = out.report;
  for (const k of ['mapped', 'approximated', 'dropped']) rep[k] = rep[k].filter((x) => !/^Wave/.test(x));
  if (i >= 0) { d[0x26] = all[i].bank; d[0x27] = all[i].no; (norm(all[i].name) === norm(want) ? rep.mapped : rep.approximated).push(norm(all[i].name) === norm(want) ? 'Wave' : `Wave ${want} → ${all[i].name}`); } else rep.approximated.push('Wave left to choose');
  if (c.name) F.setName(d, c.name);
  return { data: d, report: tidy(rep) };
}

// ------------------------------------------------------------------ voices
const nameOfTone = (bank, no) => F.toneName(bank, no) ?? `${F.TONE_BANKS.find(([b]) => b === bank)?.[1] ?? 'Tone'} ${no + 1}`;
export function voiceToCommon(d) {
  const on = [0, 1, 2, 3].map(F.elementAt).filter((a) => d[a] & 128), a = on[0];
  return {
    model: COMMON_MODEL, kind: 'patch', name: F.nameOf(d), voice: { mode: 'poly', bendUp: d[0x47], bendDown: d[0x47] },
    osc: on.map((e) => { const name = nameOfTone(d[e] & 15, d[e + 1]); return { wave: ((d[e] & 15) === 4 && PLAIN[name]) || `rom:${name}`, coarse: d[e + 6] & 128 ? 0 : d[e + 5] - 64, fine: 0, level: u(d[e + 2], 127), pan: pan(d[e + 3]) }; }),
    ...(a === undefined ? {} : { filter: { type: 'lpf', slope: 12, cutoff: u(127 + signed(d[a + 0x26]), 127), resonance: u(signed(d[a + 0x27]), 99), envDepth: 0 } }),
    amp: { level: u(d[0x34], 127) }, effects: insertedOf(d, on.some((e) => d[e] & 64)), extra: exact('voice', d),
  };
}
export function voiceFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport(), choices = [];
  if (keep(c, 'voice', d, r)) return { data: d, report: r, choices };
  const start = F.INIT.voice(), bal = c.mix?.balance ?? 0, level = (o, i) => o.level ?? (i === 0 ? Math.min(1, 1 - bal) : i === 1 ? Math.min(1, 1 + bal) : 1), shift = (o) => (typeof o.coarse === 'number' ? o.coarse : o.coarse === 'wide+' ? 24 : o.coarse ? -24 : 0);
  const all = (c.osc || []).map((o, i) => [o, i]).filter(([o]) => o && o.on !== false).map(([o, i]) => [o, level(o, i)]).filter(([, l]) => l > 0).sort((x, y) => y[1] - x[1]), used = all.length ? all.slice(0, 4) : [[{ wave: 'saw' }, 1]];
  const f = c.filter || {}, env = c.amp?.env, fx = putInserted(c.effects, d, r);
  if (all.length > 4) r.dropped.push(`${all.length - 4} oscillator(s): a voice has four elements`);
  for (let n = 0; n < 4; n++) {
    const a = F.elementAt(n), o = used[n]?.[0];
    d.set(start.subarray(F.elementAt(0), F.elementAt(1)), a);
    if (!o) { d[a] &= 127; continue; }
    const id = String(o.wave || 'saw'), name = id.startsWith('rom:') ? id.slice(4) : null, near = name ? nearestName(name, NAMES) : -1, what = used.length > 1 ? `Tone of element ${n + 1}` : 'Tone';
    let i = near;
    if (near < 0 || norm(NAMES[near]) !== norm(name)) {
      const feats = near >= 0 ? FEATS.map((x) => (x.value === near ? { ...x, id: x.id ?? 'relative' } : x)) : FEATS;
      i = Number(placeFeatureReported(r, choices, what, 'osc-wave', id, feats, near >= 0 ? feats.find((x) => x.value === near).id : 'saw', { apply: (x, w) => { const q = PRESET[Number(w ?? SAW)]; x[a] = (x[a] & ~15) | q.bank; x[a + 1] = q.no; } }) ?? SAW);
    } else r.mapped.push(what);
    const q = PRESET[i] ?? PRESET[SAW];
    d[a] = 0x80 | (fx ? 0x40 : 0) | q.bank; d[a + 1] = q.no; d[a + 2] = clamp(used[n][1] * 127, 0, 127); d[a + 5] = 64 + clamp(shift(o), -64, 63);
    if (typeof o.pan === 'number') d[a + 3] = 32 + clamp(o.pan * 31, -31, 31);
    if (Math.round(o.fine ?? 0)) { d[a + 4] = 64 + clamp(o.fine, -63, 63); r.approximated.push('Fine tune'); }
    if (typeof f.cutoff === 'number' && f.type !== 'hpf') d[a + 0x26] = clamp((f.cutoff - 1) * 127, -127, 0) & 255;
    if (f.resonance > 0.05) d[a + 0x27] = clamp(f.resonance * 60, 0, 60);
    if (env) { if (env.attack > 0.1) d[a + 0x17] = clamp(-env.attack * 60, -63, 0) & 127; if (typeof env.release === 'number') d[a + 0x1a] = clamp((0.35 - env.release) * 60, -63, 63) & 127; }
  }
  if (c.filter) { r.approximated.push('Filter cutoff and resonance → added to the tone\'s own'); if (f.type && f.type !== 'lpf') r.dropped.push(`Filter ${f.type} (the filter's kind is the tone's)`); if (f.envDepth) r.dropped.push('Filter envelope (it is the tone\'s own)'); }
  if (env) { r.approximated.push('Attack and release → added to the tone\'s own'); r.dropped.push('Decay and sustain (they are the tone\'s own)'); }
  if ((c.lfo || []).length || c.pitch?.lfo1 || f.lfo1) r.dropped.push('LFO (it is the tone\'s own)');
  const v = c.voice || {};
  if (v.bendUp !== undefined || v.bendDown !== undefined) { d[0x47] = clamp(Math.max(Math.abs(v.bendUp ?? 0), Math.abs(v.bendDown ?? 0)), 0, 12); r.mapped.push('Pitch bend range'); }
  if (c.amp?.level !== undefined) d[0x34] = clamp(c.amp.level * 127, 1, 127);
  if (v.mode && v.mode !== 'poly') r.dropped.push(`Voice mode ${v.mode} (voices are polyphonic)`);
  if (v.portamento?.on) r.dropped.push('Portamento (there is none)');
  if (used.some(([o]) => o.sync)) r.dropped.push('Oscillator sync');
  if (used.some(([o]) => o.pulseWidth !== undefined || o.pwmDepth)) r.dropped.push('Pulse width');
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring / cross modulation');
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  if (c.controller?.depths && Object.keys(c.controller.depths).length) r.dropped.push('Controller depths');
  if (c.name) F.setName(d, c.name);
  return { data: d, report: tidy(r), choices };
}

// ------------------------------------------------------------------ drum voices
export function drumToCommon(d) {
  const notes = Array.from({ length: F.KEYS }, (_, i) => i).filter((i) => d[F.keyAt(i)] & 128 && d[F.keyAt(i) + 2]).map((i) => { const k = F.keyAt(i), name = nameOfTone(d[k] & 15, d[k + 1]); return { note: F.FIRST_KEY + i, wave: `rom:${name}`, name, coarse: d[k + 5] - 64, level: u(d[k + 2], 127), pan: pan(d[k + 3]) }; });
  return { model: COMMON_MODEL, kind: 'rhythm', name: F.nameOf(d), notes, effects: insertedOf(d, notes.some((n) => d[F.keyAt(n.note - F.FIRST_KEY)] & 64)), extra: exact('drum', d) };
}
// what a drum of another instrument is, by its name, then by the General MIDI note
const DRUM = [[/open.*(hh|hat)|(hh|hat).*op/i, 'HHOpen'], [/ped.*(hh|hat)|(hh|hat).*ped/i, 'HHPedal'], [/hat|\bhh/i, 'HHClose'], [/china/i, 'CyChina'], [/crash|splash/i, 'CyCrush'], [/ride.*bell/i, 'CyBell'], [/ride|cymb/i, 'CyRide'], [/side|rim|stick/i, 'SDSide'], [/clap/i, 'ClpAnlg'], [/cow/i, 'Cowbell'], [/cabasa/i, 'Cabasa'], [/marac/i, 'Mrcas'], [/shak/i, 'Shaker'], [/tamb/i, 'Tambrn'], [/timbal/i, 'Timble'], [/conga/i, 'CongaOp'], [/bongo/i, 'Bongo'], [/agogo/i, 'Agogo'], [/clave/i, 'Clave'], [/castan/i, 'Castanet'], [/triang/i, 'Triangle'], [/guiro/i, 'Guiro'], [/cuica/i, 'CuiKH'], [/wood ?b/i, 'WoodBlk'], [/scratch/i, 'Scrach'], [/tom/i, 'TMStdR'], [/snare|\bsd|\bsn/i, 'SDStdH'], [/kick|bass ?dr|\bbd/i, 'BDStdH']];
const GM = { 35: 'BDRmH', 36: 'BDStdH', 37: 'SDSide', 38: 'SDStdH', 39: 'ClpAnlg', 40: 'SDRmH1', 41: 'TMStdF', 42: 'HHClose', 43: 'TMStdF', 44: 'HHPedal', 45: 'TMStdR', 46: 'HHOpen', 47: 'TMStdR', 48: 'TMStdR', 49: 'CyCrush', 50: 'TMStdR', 51: 'CyRide', 52: 'CyChina', 53: 'CyBell', 54: 'Tambrn', 55: 'CyCrush', 56: 'Cowbell', 57: 'CyCrush', 58: 'VbSlp', 59: 'CyRide', 60: 'Bongo', 61: 'Bongo', 62: 'CongaMt', 63: 'CongaOp', 64: 'Tumba', 65: 'Timble', 66: 'Timble', 67: 'Agogo', 68: 'Agogo', 69: 'Cabasa', 70: 'Mrcas', 71: 'Whistle', 72: 'Whistle', 73: 'Guiro', 74: 'Guiro', 75: 'Clave', 76: 'WoodBlk', 77: 'WoodBlk', 78: 'CuiKH', 79: 'CuiKL', 80: 'Triangle', 81: 'Triangle' };
const drumTone = (name) => (name === 'Whistle' ? PRESET.find((t) => t.name === name) : tone2(name));
export function drumFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (keep(c, 'drum', d, r)) return { data: d, report: r };
  const fx = putInserted(c.effects, d, r), blank = F.INIT.drum();
  for (let i = 0; i < F.KEYS; i++) { d.set(blank.subarray(F.keyAt(i), F.keyAt(i) + F.KEY), F.keyAt(i)); d[F.keyAt(i)] &= 127; }
  let out = 0, off = 0;
  for (const n of c.notes || []) {
    const i = n.note - F.FIRST_KEY, text = String(n.name || n.label || String(n.wave ?? '').replace(/^rom:/, ''));
    if (!(i >= 0 && i < F.KEYS)) { out++; continue; }
    const same = [...PRESET].reverse().find((t) => norm(t.name) === norm(text)), like = DRUM.find(([re]) => re.test(text))?.[1] ?? GM[n.note], t = same ?? (like && drumTone(like)), k = F.keyAt(i);
    if (!t) { off++; continue; }
    if (!same) r.approximated.push(`${F.noteName(n.note)} ${text} → ${t.name}`);
    d[k] = 0x80 | (fx ? 0x40 : 0) | t.bank; d[k + 1] = t.no; d[k + 2] = clamp((n.level ?? 0.85) * 127, 0, 127); d[k + 3] = 32 + clamp((typeof n.pan === 'number' ? n.pan : 0) * 31, -31, 31); d[k + 5] = 64 + clamp(same ? n.coarse ?? 0 : 0, -48, 48);
    if (/HH/.test(t.name)) d[k + 7] = 0x10; // one alternate group for the hi-hat
  }
  r.mapped.push('Keys: tone, volume, pan');
  if (out) r.dropped.push(`${out} note(s) outside C0 - C6`);
  if (off) r.dropped.push(`${off} instrument(s) with no tone like it`);
  if (c.name) F.setName(d, c.name);
  return { data: d, report: tidy(r) };
}

// ------------------------------------------------------------------ the song's multi
const BANKS = { 0: 'External', 1: 'Internal', 2: 'Song', 3: 'Preset', 4: 'General MIDI' }, VOICES = [[3, D.PRESET_VOICES], [4, D.GM_VOICES]].flatMap(([bank, l]) => l.map((name, no) => ({ bank, no, name }))), VOICE_NAMES = VOICES.map((v) => v.name);
export function multiToCommon(d) {
  const effects = {};
  [1, 2, 3].forEach((fx) => { const name = F.EFFECTS[fx].types[d[F.EFFECTS[fx].at] - 1]?.[0]; if (name && d[F.EFFECTS[fx].at + 1]) for (const k of kindsOf(name)) effects[slotOf(k)] ??= { type: slotOf(k) === k ? name : k, level: u(d[F.EFFECTS[fx].at + 1], 127) }; });
  return {
    model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', name: F.nameOf(d), tempo: (d[0x0a] << 8) | d[0x0b],
    parts: Array.from({ length: 16 }, (_, n) => { const a = F.partAt(n), drum = n === F.DRUM_PART || !!(d[a] & 16), bank = d[a] & 15, name = F.soundName(drum, bank, d[a + 1]); return { on: !!(d[a] & 128) && bank > 0, channel: n, program: d[a + 1], bank: BANKS[bank] ?? 'Internal', ...(name ? { name } : {}), level: u(d[a + 2], 127), transpose: d[a + 5] - 64, fine: 0, pan: pan(Math.max(1, d[a + 3] & 63)), ...(drum ? { rhythm: true } : {}) }; }),
    effects, extra: exact('multi', d),
  };
}
export function multiFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (keep(c, 'multi', d, r)) return { data: d, report: r };
  const parts = (c.parts || []).filter((p) => p && p.on !== false), at = new Array(16).fill(null), start = F.INIT.multi();
  let moved = 0, other = 0;
  for (const p of [...parts].sort((x, y) => Number(!!y.rhythm) - Number(!!x.rhythm))) {
    const free = (n) => !at[n] && (n !== F.DRUM_PART || p.rhythm), n = Number.isInteger(p.channel) && free(p.channel) ? p.channel : at.findIndex((_, i) => free(i));
    if (n === undefined || n < 0) { r.dropped.push('Parts beyond 16'); break; }
    if (n !== p.channel) moved++;
    at[n] = p;
  }
  at.forEach((p, n) => {
    const a = F.partAt(n);
    d.set(start.subarray(a, a + F.PART), a);
    if (!p) { d[a] &= 127; return; }
    const i = p.rhythm || !p.name ? -1 : nearestName(p.name, VOICE_NAMES), v = VOICES[i];
    if (v && norm(v.name) !== norm(p.name)) r.approximated.push(`${p.name} → ${v.name}`);
    if (!v && !p.rhythm) other++;
    d[a] = 0x80 | (p.rhythm ? 0x14 : v?.bank ?? 4); d[a + 1] = v?.no ?? 0;
    d[a + 2] = clamp((p.level ?? 1) * 127, 0, 127); d[a + 3] = 0x40 | (32 + clamp((typeof p.pan === 'number' ? p.pan : 0) * 31, -31, 31)); d[a + 5] = 64 + clamp(p.transpose ?? 0, -63, 63); d[a + 4] = 64 + clamp(p.fine ?? 0, -63, 63);
  });
  for (const i of [0x0e, 0x10]) d[i] = 0;
  if (moved) r.approximated.push(`${moved} part(s) on another channel (each part plays its own channel)`);
  if (parts.length) r.mapped.push('Parts: on, volume, pan, note shift');
  if (parts.some((p) => p.rhythm)) r.approximated.push('Drum parts → StdKit');
  if (other) r.approximated.push(`${other} part sound(s) left to choose`);
  if (parts.some((p) => p.low > 0 || (p.high !== undefined && p.high < 127))) r.dropped.push('Key ranges (parts play the whole keyboard)');
  if (Number.isFinite(c.tempo)) { const t = clamp(c.tempo, 30, 250); for (const i of [0x0a, 0x78]) { d[i] = t >> 8; d[i + 1] = t & 255; } r.mapped.push('Tempo'); }
  for (const w of wanted(c.effects)) {
    const fx = w.kind === 'reverb' ? 1 : w.kind === 'delay' ? 3 : 2, own = ownType(fx, w), t = own || (fx === 1 ? 1 : fx === 3 ? 2 : { chorus: 1, flanger: 2, phaser: 4, rotary: 6, pitch: 7, exciter: 8, wah: 9 }[w.kind]), e = F.EFFECTS[fx];
    if (!t) { r.dropped.push(`Effect ${w.name}`); continue; }
    d[e.at] = t; F.effectStart(d, fx); d[e.at + 1] = clamp(w.level * 127, 1, 127);
    if (own) r.mapped.push(`Effect ${w.name}`); else r.approximated.push(`Effect ${w.name} → ${e.types[t - 1][0]}`);
  }
  if (c.name) F.setName(d, c.name);
  return { data: d, report: tidy(r) };
}
