// Yamaha QS300 <-> the shared model (core/mainlib/common.js): voices (up to four elements as oscillators), the user drum kit, and
// the parts, drum setups and effects by the translators of the XG units (yamaha-xg-translate.js).
//
// Assumptions: envelope rates run evenly from slow (0) to fast (63), levels and depths are taken as fractions. The filter, the
// envelopes and the LFO of a voice are those of its loudest element.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, nearestName, hashBytes, effectKind, optionFeatures, placeFeatureReported } from './translate-helpers.js';
import { xgTranslator } from './yamaha-xg-translate.js';
import * as X from './yamaha-qs300-xg.js';
import * as F from './yamaha-qs300-format.js';

const FAMILY = 'yamaha-qs300';
export const { partsToCommon, partsFromCommon, drumsToCommon, drumsFromCommon, effectsToCommon, effectsFromCommon } = xgTranslator({ X, family: FAMILY, name: 'QS300' });

const PLAIN = { 94: 'square', 95: 'saw', 195: 'sine', 147: 'noise' };
const NAMES = F.WAVES.map((w) => w.name), SAW = F.WAVES.findIndex((w) => w.value === 95);
const FEATS = optionFeatures('osc-wave', NAMES.map((n, i) => [i, n]), FAMILY).map((f) => ({ ...f, id: PLAIN[F.WAVES[f.value].value] ?? null }));
const LFO = ['saw', 'triangle', 'sample-hold'], LFO_FROM = { saw: 0, 'saw-up': 0, 'saw-down': 0, triangle: 1, sine: 1, 'sample-hold': 2, random: 2, 'sample-glide': 2, square: 1 };
const u = (v, max) => Math.max(0, Math.min(1, v / max));
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const time = (rate) => 1 - rate / 63, rate = (t) => clamp((1 - (t ?? 0)) * 63, 0, 63);

const exact = (key, d) => ({ family: FAMILY, model: FAMILY, [key]: toBase64(d) });
function keep(c, key, d, r) {
  if (c.extra?.family !== FAMILY || !c.extra[key]) return false;
  const own = fromBase64(c.extra[key]);
  if (own.length !== d.length) return false;
  d.set(own);
  r.mapped.push(`all ${d.length} bytes (the same unit)`);
  return true;
}

// ------------------------------------------------------------------ voices
function effectsOf(d) {
  const out = {}, put = (slot, type, level) => { if (level > 0 && !out[slot]) out[slot] = { type, level }; };
  const t = F.typeOf(d);
  if (t?.[0]) { const kind = effectKind(t[2]) || 'chorus', slot = kind === 'reverb' || kind === 'delay' ? kind : 'modulation'; put(slot, t[2], u(d[0x1f], 127)); }
  put('reverb', 'reverb', u(d[0x0f], 127));
  put('modulation', 'chorus', u(d[0x10], 127));
  return out;
}
const OWN_TYPE = { delay: [5, 0], flanger: [0x43, 0], phaser: [0x48, 0], tremolo: [0x46, 0], rotary: [0x45, 0], distortion: [0x49, 0], overdrive: [0x4a, 0], wah: [0x4e, 0], chorus: [0x41, 0], celeste: [0x42, 0] };
function putEffects(fx, d, r) {
  d[0x0f] = 0; d[0x10] = 0; d.fill(0, 0x12, 0x1f); d[0x1f] = 64;
  let used = false;
  for (const [slot, e] of Object.entries(fx || {})) {
    if (!e || e.on === false || !(e.level ?? 1)) continue;
    const level = e.level ?? 0.5, name = String(e.type || slot), own = F.FX_TYPES.find((t) => t[0] && norm(t[2]) === norm(name)), kind = slot === 'reverb' || slot === 'delay' ? slot : effectKind(name) || 'chorus';
    if (!own && kind === 'reverb') { d[0x0f] = clamp(level * 127, 0, 127); r.mapped.push('Reverb send'); continue; }
    if (!own && kind === 'chorus' && used) { d[0x10] = clamp(level * 127, 0, 127); r.approximated.push(`Effect ${name} → chorus send`); continue; }
    const type = own ?? (OWN_TYPE[kind] && F.FX_TYPES.find((t) => t[0] === OWN_TYPE[kind][0] && t[1] === OWN_TYPE[kind][1]));
    if (!type || used) { r.dropped.push(`Effect ${name}${type ? ' (a voice has one effect)' : ''}`); continue; }
    d[0x12] = type[0]; d[0x13] = type[1]; F.loadType(d); d[0x1f] = clamp(level * 127, 1, 127); used = true;
    if (own) r.mapped.push(`Effect ${type[2]}`); else r.approximated.push(`Effect ${name} → ${type[2]}`);
  }
}

export function voiceToCommon(d) {
  const on = [0, 1, 2, 3].filter((e) => d[F.ON_AT] & (1 << e)), at = (e, a) => d[F.elementAt(e) + a];
  const main = [...on].sort((a, b) => at(b, 0x39) - at(a, 0x39))[0] ?? 0, g = (a) => at(main, a), max = Math.max(1, ...on.map((e) => at(e, 0x39)));
  const fl = [0x34, 0x35, 0x36, 0x37, 0x38].map((a) => g(a) - 64), peak = fl.slice(0, 4).reduce((x, y) => (Math.abs(y) > Math.abs(x) ? y : x), 0), name = F.waveName;
  return {
    model: COMMON_MODEL, kind: 'patch', name: F.nameOf(d),
    voice: { mode: d[0x20] ? 'poly' : 'mono', portamento: { on: !!d[0x21], time: u(d[0x22], 127) }, bendUp: Math.abs(d[0x23] - 64), bendDown: Math.abs(d[0x23] - 64) },
    osc: [0, 1, 2, 3].filter((e) => on.includes(e)).map((e) => { const w = at(e, 0) * 128 + at(e, 1); return { wave: PLAIN[w] || `rom:${name(w)}`, coarse: at(e, 0x0f) - 64, fine: at(e, 0x10) - 64, level: at(e, 0x39) / max }; }),
    pitch: { lfo1: u(g(0x0c), 63) },
    filter: { type: 'lpf', slope: 24, cutoff: u(g(0x23), 127), resonance: u(g(0x21), 63), envDepth: peak / 63, lfo1: u(g(0x0d), 15), env: { attack: time(g(0x30)), decay: time(g(0x31)), sustain: peak ? u(Math.abs(fl[3]), Math.abs(peak)) : 0, release: time(g(0x33)) } },
    amp: { level: u(d[0x0c], 127), lfo1: u(g(0x0e), 31), env: { attack: time(g(0x47)), decay: time(g(0x48)), sustain: u(g(0x4c), 127), release: time(g(0x4a)) } },
    lfo: [{ wave: LFO[g(0x07)] ?? 'triangle', rate: u(g(0x09), 63), fade: u(g(0x0b), 127) }],
    effects: effectsOf(d), extra: { ...exact('voice', d), match: hashBytes(d.subarray(F.NAME_LEN)) },
  };
}
export function voiceFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport(), choices = [];
  if (keep(c, 'voice', d, r)) return { data: d, report: r, choices };
  const a = c.amp || {}, f = c.filter || {}, v = c.voice || {}, ph = c.pitch || {}, lfo = c.lfo?.[0], bal = c.mix?.balance ?? 0;
  const all = (c.osc || []).filter((o) => o && o.on !== false), osc = (all.length ? all : [{ wave: 'saw' }]).slice(0, 4);
  if (all.length > 4) r.dropped.push(`${all.length - 4} oscillator(s): a voice has four elements`);
  d[F.ON_AT] = (1 << osc.length) - 1;
  osc.forEach((o, e) => {
    const at = F.elementAt(e), set = (k, x) => { d[at + k] = x; }, first = !e, label = `Element ${e + 1} wave`;
    d.set(F.elementInit(), at);
    const wave = (i) => { const w = F.WAVES[i] ?? F.WAVES[SAW]; set(0, w.value >> 7); set(1, w.value & 127); };
    const id = String(o.wave || 'saw'), name = id.startsWith('rom:') ? id.slice(4) : null, near = name ? nearestName(name, NAMES) : -1;
    if (near >= 0 && norm(NAMES[near]) === norm(name)) { wave(near); r.mapped.push(label); }
    else {
      const feats = near >= 0 ? FEATS.map((x) => (x.value === near ? { ...x, id: x.id ?? 'relative' } : x)) : FEATS;
      wave(Number(placeFeatureReported(r, choices, label, 'osc-wave', id, feats, near >= 0 ? feats.find((x) => x.value === near).id : 'saw', { apply: (x, w) => { const q = F.WAVES[Number(w ?? SAW)]; x[at] = q.value >> 7; x[at + 1] = q.value & 127; } }) ?? SAW));
    }
    const shift = typeof o.coarse === 'number' ? o.coarse : o.coarse === 'wide+' ? 24 : o.coarse ? -24 : 0;
    set(0x0f, 64 + clamp(shift, -32, 32)); set(0x10, 64 + clamp(o.fine ?? 0, -50, 50));
    if (Math.abs(shift) > 32) r.approximated.push(`Element ${e + 1} range ${shift} → ±32 semitones`);
    set(0x39, clamp((o.level ?? (e === 0 ? Math.min(1, 1 - bal) : e === 1 ? Math.min(1, 1 + bal) : 1)) * 127, 0, 127));
    if (a.env) { const s = clamp((a.env.sustain ?? 1) * 127, 0, 127); [rate(a.env.attack), rate(a.env.decay), 0, rate(a.env.release), s, s].forEach((x, i) => set(0x47 + i, x)); if (first) r.mapped.push('Amplitude envelope'); }
    if (c.filter) {
      const x = f.env || {}, dep = clamp((f.envDepth ?? 0) * 63, -63, 63), sus = clamp(dep * (x.sustain ?? 0), -63, 63);
      set(0x23, clamp((f.cutoff ?? 1) * 127, 0, 127)); set(0x21, clamp((f.resonance ?? 0) * 63, 0, 63)); set(0x0d, clamp(Math.abs(f.lfo1 ?? 0) * 15, 0, 15));
      [rate(x.attack), rate(x.decay), 63, rate(x.release), 64, 64 + dep, 64 + sus, 64 + sus, 64].forEach((y, i) => set(0x30 + i, y));
      if (first) { r.mapped.push('Filter cutoff'); if (f.envDepth) r.mapped.push('Filter envelope'); if (f.type && f.type !== 'lpf') r.approximated.push(`Filter ${f.type} → low pass`); if (f.keyTrack) r.dropped.push('Filter key tracking (set it with the cutoff scaling)'); }
    }
    if (lfo) { set(7, LFO_FROM[lfo.wave] ?? 1); set(9, clamp((lfo.rate ?? 0.5) * 63, 0, 63)); set(0x0b, clamp((lfo.fade ?? 0) * 127, 0, 127)); if (first) { r.mapped.push('LFO'); if (!(lfo.wave in LFO_FROM) || lfo.wave === 'square' || lfo.wave === 'sine') r.approximated.push(`LFO ${lfo.wave} → triangle`); } }
    if (ph.lfo1) set(0x0c, clamp(Math.abs(ph.lfo1) * 63, 0, 63));
    if (a.lfo1) set(0x0e, clamp(Math.abs(a.lfo1) * 31, 0, 31));
    if (ph.envDepth) { [rate(ph.env?.attack), rate(ph.env?.decay), 63, 63, 64, 64 + clamp(ph.envDepth * 63, -63, 63), 64, 64, 64].forEach((x, i) => set(0x18 + i, x)); if (first) r.approximated.push('Pitch envelope'); }
  });
  if (ph.lfo1) r.mapped.push('Pitch LFO depth');
  if (a.lfo1) r.mapped.push('Amplitude LFO depth');
  if (f.lfo2 || ph.lfo2 || a.lfo2 || (c.lfo || []).length > 1) r.dropped.push('LFO 2');
  if (v.bendUp !== undefined || v.bendDown !== undefined) { d[0x23] = 64 + clamp(Math.max(Math.abs(v.bendUp ?? 0), Math.abs(v.bendDown ?? 0)), 0, 24); r.mapped.push('Pitch bend range'); }
  if (a.level !== undefined) d[0x0c] = clamp(a.level * 127, 0, 127);
  if (v.mode) { d[0x20] = v.mode === 'poly' ? 1 : 0; r.mapped.push('Play mode'); }
  if (v.portamento) { d[0x21] = v.portamento.on ? 1 : 0; d[0x22] = clamp((v.portamento.time ?? 0) * 127, 0, 127); }
  if (osc.some((o) => o.sync)) r.dropped.push('Oscillator sync');
  if (osc.some((o) => o.pulseWidth !== undefined || o.pwmDepth)) r.dropped.push('Pulse width');
  if (c.mix?.ring || c.mix?.crossMod) r.dropped.push('Ring / cross modulation');
  if (c.tone && (c.tone.bass || c.tone.treble)) r.dropped.push('Tone (bass/treble)');
  putEffects(c.effects, d, r);
  return { data: c.name ? F.setName(d, c.name) : d, report: tidy(r), choices };
}

// ------------------------------------------------------------------ the user drum kit
const KEYS = Array.from({ length: F.KEYS }, (_, i) => F.FIRST_KEY + i);
const instruments = (d) => { const k = F.BASE_KITS[d[0]] ?? F.BASE_KITS[0]; return new Map(X.kitNotes(k.msb, k.pgm)); };
export function kitToCommon(d) {
  const names = instruments(d);
  return {
    model: COMMON_MODEL, kind: 'rhythm', name: `User Kit (${F.BASE_KITS[d[0]]?.name ?? ''})`,
    notes: KEYS.filter((n) => names.has(n)).map((note) => { const k = F.keyAt(note); return { note, wave: `rom:${names.get(note)}`, name: names.get(note), coarse: d[k] - 64, fine: d[k + 1] - 64, level: u(d[k + 2], 127), pan: d[k + 4] ? (d[k + 4] - 64) / 63 : 0, sends: { reverb: u(d[k + 5], 127), chorus: u(d[k + 6], 127) } }; }),
    extra: { ...exact('kit', d), match: hashBytes(d) },
  };
}
export function kitFromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (keep(c, 'kit', d, r)) return { data: d, report: r };
  const names = instruments(d), all = [...names];
  let out = 0;
  for (const n of c.notes || []) {
    if (!(n.note >= F.FIRST_KEY && n.note < F.FIRST_KEY + F.KEYS) || !names.has(n.note)) { out++; continue; }
    const k = F.keyAt(n.note), text = String(n.name || n.label || ''), same = all.some(([note, x]) => note === n.note && norm(x) === norm(text));
    if (same) { d[k] = 64 + clamp(n.coarse ?? 0, -64, 63); d[k + 1] = 64 + clamp(n.fine ?? 0, -64, 63); } else if (text) r.approximated.push(`${X.noteText(n.note)} ${text} → ${names.get(n.note)}`);
    if (typeof n.level === 'number') d[k + 2] = clamp(n.level * 127, 0, 127);
    if (typeof n.pan === 'number') d[k + 4] = clamp(64 + n.pan * 63, 1, 127);
    if (typeof n.sends?.reverb === 'number') d[k + 5] = clamp(n.sends.reverb * 127, 0, 127);
  }
  r.mapped.push('Keys: volume, pan, reverb');
  if (out) r.dropped.push(`${out} note(s) outside C0 - C5`);
  return { data: d, report: tidy(r) };
}
