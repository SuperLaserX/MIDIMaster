// The parameters of the Yamaha CP4 STAGE and CP40 STAGE as the editor shows them: value texts, voices by name, the settings and presets of the chosen
// effect, and what the voice and other settings hide (docs/devices/yamaha-cp4-stage.md).
import { readValue, writeValue } from './yamaha-motif-format.js';
import { choice } from './yamaha-motif-show.js';
import { cp5Formats } from './yamaha-cp5-params.js';
import { LOW_PEAK } from './yamaha-cp5-map.js';
import { startValues, presetNames } from './yamaha-cp4-map.js';

const range = (n) => Array.from({ length: n }, (_, i) => i), OFF_ON = [[0, 'off'], [1, 'on']], HIDE = { hidden: true }, numbered = (n) => range(n).map((i) => [i, String(i + 1)]), CHANNELS = numbered(16), PROGRAMS = numbered(128);
const EFFECT = ['off', 'effect A, more', 'effect A, less', 'effect B, more', 'effect B, less', 'volume'];
export const cp4Formats = {
  ...cp5Formats, basicChannel: { options: () => [...CHANNELS, [127, 'off']] }, velocity4: choice(['normal', 'narrow', 'wide 1', 'wide 2', 'fixed']), popup: choice(['off', '1 s', '1.5 s', '2 s', '3 s', '4 s', '5 s', 'stays']), clock: choice(['internal', 'external', 'automatic']), countIn: choice(['off', '1 measure', ...range(7).map((i) => `${i + 2} measures`)]),
  toEffect: choice(EFFECT), toEffectSwitch: choice(['off', 'effect A', 'effect B']), compPreset: choice(presetNames('8.32')),
};

// ------------------------------------------------------------------ voices
/** list: [[bank LSB, what it holds, 'name|name...']]; the bank MSB is always 63. */
export function cp4Voices(list, cp40) {
  const rows = list.flatMap(([lsb, cat, names]) => names.split('|').map((n, i) => [lsb << 7 | i, n, cat])), byCode = new Map(rows.map((r) => [r[0], r])), byName = new Map(rows.map((r) => [r[1], r[0]])), options = rows.map(([c, n, cat]) => [c, `${cat} ${(c & 127) + 1}: ${n}`]);
  const plain = (n) => n.replace(/[\s.]/g, '').toLowerCase(), loose = new Map(rows.map((r) => [plain(r[1]), r[0]]));
  const strike = (c) => (cp40 ? c >> 7 === 3 && (c & 127) < 9 : c >> 7 === 3 || c >> 7 === 4), cp = (c) => (cp40 ? c >> 7 === 3 && (c & 127) < 17 : c >> 7 === 5 && (c & 127) < 8);
  return { options, name: (c) => byCode.get(c)?.[1], category: (c) => byCode.get(c)?.[2], code: (n) => byName.get(n) ?? loose.get(plain(n ?? '')), strike, keyOff: (c) => c >> 7 < 3 || c >> 7 === 6 || strike(c) || cp(c) };
}

// ------------------------------------------------------------------ effects
export const slotOf = (_effects, base) => ({ 360100: 'rev', 360200: 'cho', 380000: 'ins', 390000: 'ins' })[base];
/** What the unit does at a new effect type: its first preset with the start values of the program. */
export function startEffect(_effects, slot, d, at) {
  const code = readValue(d, at, 6), v = startValues(slot, `${code >> 8}.${code & 127}`);
  d[at + 2] = 0; for (const i of range(16)) writeValue(d, at + 4 + 2 * i, 1, v[i]);
  return d;
}

/** The parameters of object `key`. spec: { cp40, parts: their names }; voices: cp4Voices(). */
export function cp4Params({ F, effects, spec, key, view, voices }) {
  const out = [], voiceAt = (d, i) => { const o = F.blockAt(key, '370000', i).at; return d[o + 1] << 7 | d[o + 2]; }, codeAt = (d, b) => readValue(d, b.at, 6);
  const [A, B, C] = spec.parts, effectParts = spec.cp40 ? ['none', A, B, `${A} and ${B}`] : ['none', A, B, `${A} and ${B}`, C, `${A} and ${C}`, `${B} and ${C}`];
  for (const p of F.params(key, view)) {
    const { block: b, extra: x } = p, own = (o) => b.at + o, slot = slotOf(null, b.base);
    if (x.cp4 && spec.cp40) continue;
    if (x.bits) { for (const [n, label, only] of x.bits) if (!only || !spec.cp40) out.push({ ...p, key: `${p.key}_b${n}`, label, min: 0, max: 1, options: OFF_ON, control: 'switch', get: (d) => d[p.offset] >> n & 1, set: (d, v) => { d[p.offset] = (d[p.offset] & ~(1 << n)) | (v ? 1 << n : 0); } }); continue; }
    if (x.zone) {
      out.push({ ...p, key: `${p.key}_b4`, label: 'Zone', min: 0, max: 1, options: OFF_ON, control: 'switch', get: (d) => d[p.offset] >> 4 & 1, set: (d, v) => { d[p.offset] = (d[p.offset] & 15) | (v ? 16 : 0); } });
      out.push({ ...p, label: 'MIDI channel', min: 0, max: 15, options: CHANNELS, get: (d) => d[p.offset] & 15, set: (d, v) => { d[p.offset] = (d[p.offset] & 16) | v; } }); continue;
    }
    // ------------------------------------------------ effects
    if (x.fx !== undefined) { out.push({ ...p, dynamic: (d) => { const r = effects[slot].types.get(codeAt(d, b))?.params.get(x.fx); return r ? { hidden: false, label: r.label, min: r.min, max: r.max, options: r.options, format: r.format, parse: r.parse } : HIDE; } }); continue; }
    if (p.type === 6) { out.push({ ...p, options: effects[slot].options, effectType: slot, set: (d, v) => { if (codeAt(d, b) === v) return; writeValue(d, p.offset, 6, v); startEffect(effects, slot, d, p.offset); } }); continue; }
    if (x.preset) {
      const names = (d) => { const c = codeAt(d, b); return presetNames(`${c >> 8}.${c & 127}`).map((t, i) => [i, t]); };
      out.push({ ...p, loads: true, options: names(new Uint8Array(F.KIND[key].size)), dynamic: (d) => { const l = names(d), now = d[p.offset]; return l.length < 2 && !now ? HIDE : { hidden: false, options: l.some(([v]) => v === now) ? l : [...l, [now, `Preset ${now + 1}`]] }; } }); continue;
    }
    if (x.not && spec.cp40) { out.push({ ...p, set: (d, v) => { d[p.offset] = v; if (v) d[p.offset + x.not] = 0; } }); continue; } // one part for both: the unit turns the other off
    if (x.effectParts) { out.push({ ...p, options: effectParts.map((t, i) => [i, t]) }); continue; }
    // ------------------------------------------------ voices
    if (x.voice) {
      const l = voices.options, bank = p.offset - 1;
      out.push({ ...p, size: 1, min: 0, max: 16383, options: l, voice: true, loads: true, get: (d) => voiceAt(d, b.i), set: (d, v) => { d[bank] = v >> 7; d[p.offset] = v & 127; }, dynamic: (d) => { const v = voiceAt(d, b.i); return { options: l.some(([c]) => c === v) ? l : [...l, [v, `Voice ${v >> 7} / ${(v & 127) + 1}`]] }; } }); continue;
    }
    if (x.quarter) { out.push({ ...p, min: -16, max: 16, get: (d) => Math.round((d[p.offset] - 64) / 4), set: (d, v) => { d[p.offset] = Math.min(127, 64 + 4 * v); }, format: (v) => `${v > 0 ? '+' : ''}${v}` }); continue; } // the program keeps each fourth value, and 127 for +16
    if (x.of) { out.push({ ...p, dynamic: (d) => ({ hidden: !voices[x.of](voiceAt(d, b.i)) }) }); continue; }
    if (x.loads) { out.push({ ...p, loads: true }); continue; }
    // ------------------------------------------------ what other settings hide
    if (x.lowBand) { out.push({ ...p, dynamic: (d) => ({ min: d[own(3)] ? LOW_PEAK : p.min }) }); continue; }
    if (x.lowShape) { out.push({ ...p, set: (d, v) => { d[p.offset] = v; if (v) d[own(1)] = Math.max(d[own(1)], LOW_PEAK); } }); continue; }
    if (x.peak) { out.push({ ...p, dynamic: (d) => ({ hidden: !d[p.offset + 1] }) }); continue; }
    if (x.fixed) { out.push({ ...p, dynamic: (d) => ({ hidden: d[own(16)] !== 4 }) }); continue; }
    if (x.root) { out.push({ ...p, dynamic: (d) => ({ hidden: !d[own(7)] }) }); continue; }
    if (x.memory) { out.push({ ...p, options: range(128).map((i) => [i, String(i + 1).padStart(3, '0')]) }); continue; }
    if (x.slider) { const l = ['off', ...spec.parts].map((t, i) => [i, t]); out.push({ ...p, options: l }); continue; }
    if (b.base === '3a0000' && /est key$/.test(p.label)) { // the two ends do not cross: the unit moves the other one along
      const low = p.offset === own(3), other = own(low ? 4 : 3); out.push({ ...p, set: (d, v) => { d[p.offset] = v; if (low ? d[other] < v : d[other] > v) d[other] = v; } }); continue;
    }
    if (x.program) { out.push({ ...p, options: PROGRAMS }); continue; }
    if (x.number) { out.push({ ...p, input: 'number' }); continue; }
    out.push(p);
  }
  // the switch of a card stands first in it
  const cards = new Map(), leads = (p) => p.label === 'Zone' || p.label === p.group || (p.label === 'Compressor' && p.group === 'Master compressor');
  for (const p of out) { const id = `${p.key.split('_')[0]}|${p.section}|${p.group}`; cards.set(id, [...(cards.get(id) ?? []), p]); }
  return [...cards.values()].flatMap((l) => [...l.filter(leads), ...l.filter((p) => !leads(p))]);
}

/** The messages of one changed setting. */
export const sendCp4 = (F) => (p, v, d, ctx) => {
  const { at, addr } = p.block, bytes = (from, n) => F.change(ctx, [addr[0], addr[1], addr[2] + from], Array.from(d.subarray(at + from, at + from + n)));
  if (p.voice) return [bytes(1, 1), bytes(2, 1)]; // bank, then program: the unit takes the voice at the program
  if (p.effectType) return bytes(0, 2);
  // the switch of a pre-amplifier: a single change always sets the same value, and a bulk of its block alone puts the start values into all others: the whole performance goes
  if (p.extra?.fx === 15 && slotOf(null, p.block.base) === 'ins') return F.toMessages('performance', ctx, d, F.KIND.performance.header);
  return F.sendParam(p, v, d, ctx);
};
