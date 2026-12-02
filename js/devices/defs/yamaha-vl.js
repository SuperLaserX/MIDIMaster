// Yamaha VL engine (Virtual Acoustic synthesis): the VL element ("Current VL Parameter", Table 7 of the EX5 data
// list: 1387 bytes of 7-bit data, address = byte offset as am x 128 + al) as editor parameters, with no transport
// of its own: a model gives the parameters a `section` and sends each change itself (vlValue below: the stored
// 7-bit bytes, high first). The EX5 / EX5R use model 57h at 20 am al (the VL edit buffer: the VL wave of the
// voice selected) and 31 00 nn (the 16 user VL voices VL257-272); docs/devices/yamaha-ex5-handoff.md "Stage 6"
// has what is known of the VL70-m, VL1 and PLG100-VL formats.
//
// The parameter list is generated from the data list (yamaha-vl-map.js, tools/yamaha/vl_table7.mjs): no Yamaha
// panel shows these values (the EX5 firmware has no screen, descriptor or string for them: its VL pages edit the
// voice's element, yamaha-ex-awm.js), so their texts are the data list's: note names C-2..G8, controller numbers
// "off, 1-95, AT, VELOCITY, PB", signed values, named modes. Signed values are two's complement: 7 bits in one
// byte (40h-3Fh = -64..+63), 8 / 9 / 10 bits over two bytes (01 01 - 00 7F = -127..+127).

import { VL_MAP, VL_SIZE, VL_WAVES } from './yamaha-vl-map.js';
import { COMMON_MODEL, emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';

export { VL_SIZE, VL_WAVES, VL_MAP };
export const VL_NAME_LEN = 10;
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 2}`;
/** Controller numbers as the data list gives them: off, 1-95, AT, VELOCITY, PB. */
export const ctlName = (v) => (v === 0 ? 'off' : v <= 95 ? String(v) : ['AT', 'VELOCITY', 'PB'][v - 96] ?? `${v} (beyond the range)`);
const signedText = (v) => (v > 0 ? `+${v}` : String(v));

/** The sections of a VL element page: [key, label, groups]. */
export const VL_SECTIONS = [
  ['vlCtrl', 'Controllers', ['Name', 'Controllers', 'Pitch and range', 'Reserve']],
  ['vlDriver', 'Driver and pipe', ['Driver', 'Reed', 'Pipe/String', 'Outputs and tap', 'Excitation']],
  ['vlEmb', 'Embouchure', ['Embouchure']],
  ['vlNoise', 'Breath and throat', ['Breath Noise', 'Throat Formant', 'Beat']],
  ['vlMod', 'Modifiers', ['Harmonic Enhancer', 'Dynamic Filter', 'EQ', 'Resonator']],
  ['vlEg', 'EGs and vibrato', ['Pressure EG', 'Pitch & Embouchure EG', 'Amplitude & Filter EG', 'Vibrato', 'Growl', 'Pitch Compensation']],
  ['vlLen', 'Pipe length per key', ['Pipe/String Length (per key)', 'Pipe/String Length Derivative (per key)']],
];
const sectionOf = (group) => VL_SECTIONS.find(([, , g]) => g.includes(group))?.[0] ?? 'vlCtrl';

/** The stored value of a VL parameter (offset / size in the element): one 7-bit byte, or two (high x 128 + low). */
export const vlRaw = (d, off, size) => (size === 2 ? (d[off] & 0x7f) * 128 + (d[off + 1] & 0x7f) : d[off] & 0x7f);
/** The stored value of parameter p in data d (what a parameter change carries). */
export const vlValue = (d, p) => vlRaw(d, p.offset, p.size);

/**
 * The parameters of a VL element at bytes base..base + 1386 of the object data. Each has `vl: {offset, size}`
 * (offset in the element: the address) and `section` (one of VL_SECTIONS, prefixed by `sectionPrefix`).
 */
export function vlParams({ base = 0, prefix = 'vl', sectionPrefix = '' } = {}) {
  const P = VL_MAP.map(([off, size, kind, min, max, label, group, list]) => {
    const p = { key: `${prefix}${off}`, label, group, section: sectionPrefix + sectionOf(group), offset: base + off, size: 1, min, max, vl: { offset: off, size } };
    if (size === 2) {
      // two 7-bit bytes, high first
      const span = kind === 's' ? 2 ** (Math.ceil(Math.log2(-min)) + 1) : 0;
      p.size = 2;
      p.get = (d) => { const r = vlRaw(d, base + off, 2); return span && r >= span / 2 ? r - span : r; };
      p.set = (d, v) => { const r = v < 0 ? v + span : v; d[base + off] = (r >> 7) & 0x7f; d[base + off + 1] = r & 0x7f; };
      if (kind === 's') p.format = signedText;
      else if (max > 255) p.control = 'number';
      return p;
    }
    p.bits = 7;
    switch (kind) {
      case 's': p.signed = true; p.format = signedText; break;
      case 'note': p.options = Array.from({ length: 128 }, (_, v) => [v, noteName(v)]); p.format = noteName; break;
      case 'ctl': p.options = Array.from({ length: max + 1 }, (_, v) => [v, ctlName(v)]); p.format = ctlName; break;
      case 'list': p.options = list.map((t, v) => [v, t]); p.format = (v) => list[v] ?? `${v} (beyond the range)`; break;
      case 'char': p.control = 'number'; p.max = 126; // the unit stores 7Fh as 7Eh (measured)
        p.format = (v) => `${String.fromCharCode(v)} (${v})`; p.help = 'The Name box at the top of the page sets the whole name.'; break;
      case 'res': p.control = 'number'; p.readOnly = true; p.label = label; p.help = 'A reserve byte of the data list: shown as stored.'; break;
      default: break;
    }
    return p;
  });
  // breakpoints rise from 1 to the last of a group: the unit keeps each between its neighbours (measured on an EX5,
  // 2026-11-30: a breakpoint set beyond them is stored as the neighbour's value), so their range follows them
  const bp = new Map(P.map((p) => [p.label, p]));
  for (const p of P) {
    const m = /^(.*Breakpoint )(\d+)$/.exec(p.label);
    if (!m) continue;
    const prev = bp.get(`${m[1]}${+m[2] - 1}`), next = bp.get(`${m[1]}${+m[2] + 1}`);
    // a breakpoint goes as the whole element: some breakpoint parameter changes store a fixed value on the EX5
    // (Vibrato Speed Breakpoint 1 / 2, Amplitude & Filter EG Attack Rate 2 Breakpoint 2: measured)
    p.whole = true;
    p.help = 'Between the breakpoints before and after it (the EX5 keeps it there). Sent with the whole VL element.';
    p.dynamic = (d) => {
      if (!d) return {};
      const lo = prev ? d[prev.offset] & 0x7f : 0, hi = next ? d[next.offset] & 0x7f : 127;
      const v = d[p.offset] & 0x7f;
      const a = Math.min(lo, v), b = Math.max(hi, v);
      return { min: a, max: b, options: Array.from({ length: b - a + 1 }, (_, k) => [a + k, noteName(a + k)]) };
    };
  }
  // the child reed resonance frequency: with Extend Control off the unit keeps 8 bits (0-255) of the control values
  // and their offsets (the high byte's bit 0 only; measured on an EX5, 2026-11-30); on: the data list's ranges
  const ext = P.find((p) => p.label === 'Embouchure Child Reed Resonance Freq Extend Control');
  for (const p of P) {
    if (!/^Embouchure Child Reed Resonance Freq Control(\((min|max)\)$| Offset)/.test(p.label)) continue;
    p.dynamic = (d) => (d && !(d[ext.offset] & 1) ? { min: 0, max: 255, help: 'Extend Control is off: 0-255.' } : {});
  }
  return P;
}

export const vlName = (d, base = 0) => String.fromCharCode(...Array.from(d.subarray(base, base + VL_NAME_LEN), (c) => (c & 0x7f) < 32 ? 32 : c & 0x7f)).trimEnd();
export function setVlName(d, name, base = 0) {
  const s = String(name ?? '');
  for (let i = 0; i < VL_NAME_LEN; i++) { const c = s.charCodeAt(i); d[base + i] = c >= 32 && c <= 126 ? c : 32; }
  return d;
}

/** A VL wave's text ("133 Trumpet!"): 1-256 the presets, 257-272 the user VL voices (named by `userName`). */
export function vlWaveText(n, userName) {
  const num = String(n).padStart(3, '0');
  if (n >= 257 && n <= 272 && userName) return `${num} ${userName(n - 257) ?? VL_WAVES[n - 1]}`;
  return VL_WAVES[n - 1] ? `${num} ${VL_WAVES[n - 1]}` : num;
}

// ---- translator (family "yamaha-vl": the VL element itself, shared by every VL model with this format)
const FAMILY = 'yamaha-vl';
const at = (label) => VL_MAP.find((e) => e[5] === label)[0];
// the amplitude & filter EG (0-127 rates and level): the shared model's amplitude envelope
const AEG = { attack: at('Amplitude & Filter EG Attack Rate 1'), decay: at('Amplitude & Filter EG Decay Rate'), sustain: at('Amplitude & Filter EG Sustain Level'), release: at('Amplitude & Filter EG Release Rate') };
const VIB = { rate: at('Vibrato Speed'), depth: at('Vibrato Depth'), delay: at('Vibrato Delay Time') };

/** The shared synth model of a VL element (d: its 1387 bytes). */
export function vlToCommon(d, { model = 'yamaha-vl' } = {}) {
  const time = (o) => 1 - unit(d[o]);
  return {
    model: COMMON_MODEL, kind: 'patch', name: vlName(d),
    osc: [{ wave: `vl:${vlName(d)}` }],
    amp: { env: { attack: time(AEG.attack), decay: time(AEG.decay), sustain: unit(d[AEG.sustain]), release: time(AEG.release) } },
    lfo: [{ wave: 'sine', rate: unit(d[VIB.rate]), fade: unit(d[VIB.delay]) }],
    pitch: { lfo1: unit(d[VIB.depth]) },
    extra: { family: FAMILY, model, vl: toBase64(d), match: hashBytes(d.subarray(VL_NAME_LEN)) },
  };
}

/** A VL element from the shared model: the same family keeps every byte; otherwise `base` (or `init`) with the
 *  name, the amplitude envelope and the vibrato. */
export function vlFromCommon(c, base, init) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.vl) {
    const src = fromBase64(c.extra.vl);
    const d = Uint8Array.from(init);
    d.set(src.subarray(0, VL_SIZE));
    r.mapped.push('the whole VL element (same family)');
    return { data: d, report: r };
  }
  const d = base && base.length === VL_SIZE ? Uint8Array.from(base) : Uint8Array.from(init);
  setVlName(d, c?.name ?? '');
  r.mapped.push('name');
  const env = c?.amp?.env;
  if (env) {
    const rate = (t) => fromUnit(1 - (t ?? 0));
    d[AEG.attack] = rate(env.attack); d[AEG.decay] = rate(env.decay); d[AEG.sustain] = fromUnit(env.sustain ?? 1); d[AEG.release] = rate(env.release);
    r.approximated.push('amplitude envelope (amplitude & filter EG rates)');
  }
  const l = c?.lfo?.[0];
  if (l?.rate !== undefined) { d[VIB.rate] = fromUnit(l.rate); r.approximated.push('vibrato speed'); }
  if (c?.pitch?.lfo1 !== undefined) { d[VIB.depth] = fromUnit(Math.abs(c.pitch.lfo1)); r.approximated.push('vibrato depth'); }
  if (c?.osc?.length) r.dropped.push('oscillators (a VL element is a physical model: the driver, pipe and their controls stay as they are)');
  for (const k of ['filter', 'effects', 'mix']) if (c?.[k]) r.dropped.push(k);
  return { data: d, report: tidy(r) };
}
