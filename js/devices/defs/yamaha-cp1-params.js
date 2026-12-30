// The parameters of the Yamaha CP1 as the editor shows them: value texts, the settings of the chosen voice, pre-amplifier and effect, what the knobs move, and
// what other settings hide (docs/devices/yamaha-cp1.md).
import { readValue, writeValue } from './yamaha-motif-format.js';
import { choice } from './yamaha-motif-show.js';
import { cp5Formats, PRE_AMP as CP5_PRE } from './yamaha-cp5-params.js';
import { LOW_PEAK } from './yamaha-cp5-map.js';
import { LABELS, startValues, PIANO_OF, MORE_OF } from './yamaha-cp1-map.js';
import { PRE } from './yamaha-cp1-data.js';

const range = (n) => Array.from({ length: n }, (_, i) => i), OFF_ON = [[0, 'off'], [1, 'on']], HIDE = { hidden: true }, KEY = 'performance', M = 64;
const list = (pairs) => ({ options: (min, max) => pairs.filter(([v]) => v >= min && v <= max) }), signed = (v) => `${v > 0 ? '+' : ''}${v}`;
export const cp1Formats = {
  ...cp5Formats, curve: choice(['flat', 'stretch']), switchCc1: list(cp5Formats.switchCc.options(0, 127).filter(([v]) => v !== 98)), number16: list(range(16).map((i) => [i, String(i + 1)])), resonance: choice(['type 1', 'type 2']),
  sustainPedal: choice(['switch (sustain)', 'FC3, half pedal', 'FC3, no half pedal', 'FC4 / FC5']), keyboard: choice(['layer', 'split', 'zones']), toSwitch1: choice(['off', 'vibrato', 'modulation effect', 'power amplifier']),
  toLeft: choice(['off', 'soft', 'vibrato', 'modulation effect', 'power amplifier']), toCenter: choice(['off', 'sostenuto', 'vibrato', 'modulation effect', 'power amplifier']), from64: { show: (v) => String(v - M), parse: (t) => M + Math.round(parseFloat(t)) },
};

// ------------------------------------------------------------------ voices
const VOICES = ['CF 3Band', 'CF 2Band', 'S6 3Band', 'S6 2Band', 'CP80', 'CP88', '71Rd I', '73Rd I', '75Rd I', '78Rd II', 'Dyno', '69Wr', '77Wr', 'DX EP 1', 'DX EP 2', 'DX EP 3', 'DX EP 4'];
export const voiceName = (v) => VOICES[v], voiceCode = (name) => { const i = VOICES.indexOf(name); return i < 0 ? undefined : i; };
export const voiceOptions = VOICES.map((n, i) => [i, `${i < 4 ? 'Grand piano' : i < 6 ? 'Electric grand' : i < 13 ? 'Electric piano' : 'FM piano'}: ${n}`]);
const setEffect = (d, at, type, values) => { d[at] = type >> 8; d[at + 1] = type & 127; for (let i = 0; i < 17; i++) writeValue(d, at + 2 + 2 * i, 1, values[i] ?? 0); return d; };
/** The switch of a pre-amplifier is there twice: byte 36 and its setting 16 (low byte 33). The unit keeps both alike. */
export const PRE_SWITCH = 36, PRE_TWIN = 33;
/** What the unit does at a new voice: it loads the pre-amplifier of the voice, with its switch as it was, and the hidden resonance of the grand pianos. */
export function loadVoice(F, d, i) {
  const v = d[F.blockAt(KEY, '310000', i).at + 2], [type, values] = PRE[v], p = F.blockAt(KEY, '311000', i).at;
  setEffect(d, p, type, values.split(' ').map(Number)); d[p + PRE_TWIN] = d[p + PRE_SWITCH];
  const w = F.blockAt(KEY, '313000', i).at; if (v < 4 && d[w] < 0x36) startEffect(null, 'pow', d, Object.assign(d, { [w]: 0x36, [w + 1]: 0 }) && w); // no speaker amplifier for a grand piano
  const r = F.blockAt(KEY, '315000', i).at; setEffect(d, r, v < 4 ? 0xd30 : 0, v < 4 ? { 9: 26 } : {});
  return d;
}
/** What the unit does at a new effect type: the start values of its program. */
export function startEffect(_effects, _slot, d, at) { const code = readValue(d, at, 6); return setEffect(d, at, code, startValues(`${code >> 8}.${code & 127}`)); }
const OUTPUT = (type) => (type === 0x36 ? 0 : type === 0x37 ? 1 : 4); // where a power amplifier has its output level
/** What the unit does with the power amplifiers after any change: a new one keeps the output level, and a hidden speaker block follows the speaker amplifiers. */
export function settlePower(F, before, d) {
  for (const i of [0, 1]) {
    const a = F.blockAt(KEY, '313000', i).at, s = F.blockAt(KEY, '314000', i).at, was = before[a], now = d[a];
    if (was !== now) writeValue(d, a + 2 + 2 * OUTPUT(now), 1, readValue(before, a + 2 + 2 * OUTPUT(was), 1));
    d.fill(0, s, s + 38); if (now < 0x36 && d[a + 36]) { d[s] = 0x40; d[s + 1] = d[a + 5]; d[s + 5] = d[a + 7]; d[s + 7] = d[a + 11]; }
  }
  return d;
}
export const slotOf = (_effects, base) => ({ 300100: 'rev', 312000: 'mod', 313000: 'pow' })[base];

// ------------------------------------------------------------------ the pre-amplifier by its type
const HALVES = (l) => [l, 40, 88, CP5_PRE[0x1600][0][3]], [, , , GAIN] = CP5_PRE[0x1600][14];
const TWELFTHS = '100 106 112 118 125 132 140 150 160 170 180 190 200 212 224 236 250 265 280 300 315 335 355 375 400 425 450 475 500 530 560 600 630 670 710 750 800 850 900 950'.split(' ').map(Number);
/** Frequencies in steps of a twelfth of an octave: 24 = 63 Hz, 32 = 100 Hz, 72 = 1 kHz, 122 = 18 kHz. */
const hertz = (v) => (v < 32 ? [63, 67, 71, 75, 80, 85, 90, 95][v - 24] : TWELFTHS[(v - 32) % 40] * 10 ** Math.floor((v - 32) / 40));
const frequency = (l, min, max) => [l, min, max, { show: (v) => { const f = hertz(v); return f < 1000 ? `${f} Hz` : `${Number((f / 1000).toPrecision(3))} kHz`; },
  parse: (t) => { const n = parseFloat(String(t).replace(',', '.')) * (/k/i.test(t) ? 1000 : 1); return range(99).map((i) => 24 + i).reduce((a, b) => (Math.abs(hertz(b) - n) < Math.abs(hertz(a) - n) ? b : a)); } }];
const more = { 4: ['Volume', 0, 127], 14: ['Input gain', 28, 72, GAIN] }, switched = (label, rows) => ({ ...rows, ...more, on: label });
const MIC1 = switched('Microphone amplifier', { 0: frequency('Peak 1 frequency', 24, 90), 1: HALVES('Peak 1 gain'), 2: frequency('Peak 2 frequency', 56, 122), 3: HALVES('Peak 2 gain') });
const MIC2 = switched('Microphone amplifier', { 0: HALVES('Bass'), 1: frequency('Mid frequency', 32, 122), 2: HALVES('Mid'), 3: HALVES('Treble') });
const vibrato = (type) => switched('Vibrato', CP5_PRE[type]), RD = vibrato(0x1000), WR = vibrato(0x1300);
/** What the settings are, by the type of the pre-amplifier. */
export const PRE_AMP = { 0x1000: RD, 0x1001: RD, 0x1002: RD, 0x1100: RD, 0x1200: CP5_PRE[0x1200], 0x1300: WR, 0x1301: WR, 0x1400: CP5_PRE[0x1400], 0x1401: CP5_PRE[0x1401], 0x1500: MIC1, 0x1501: MIC1, 0x1502: MIC2, 0x1503: MIC2, 0x1600: switched('Line amplifier', CP5_PRE[0x1600]) };

// ------------------------------------------------------------------ what the knobs move
/** The places of the settings on the screen of a block, where they are not simply 1, 2, 3, 4, 5 (null: no setting there). */
const SCREEN = { 32: [0, 1, 2], 33: [0, 1, 2], 34: [0, 1], 35: [0, 1, 2, 3, 6], 36: [0, 1, 2, 3, 6], 37: [1, 2, 3, 0, 6], 38: [0, null, 2, null, 6], 39: [0], 40: [0, 1, 2, 3, 9], 41: [0, 1, 2, null, 9], 54: [null, null, null, null, 0], 55: [0, 3, 4, 2, 1] };
const AMP = [0, 1, 2, null, 4], PRE_SCREEN = { 0x1200: [0, 1, 2, null, 4, 14], 0x1502: [0, 2, 1, 3, 4, 14], 0x1503: [0, 2, 1, 3, 4, 14] }, REVERB = ['Reverb time', 'Part 1 reverb send', 'Part 2 reverb send', 'Feedback high damp', 'HPF cutoff'];
const BLOCKS = [['piano', '310000'], ['pre-amplifier', '311000'], ['modulation effect', '312000'], ['power amplifier', '313000']];
const knobOptions = [[0, 'off'], ...range(8).map((i) => [i + 1, `Part ${Math.floor(i / 4) + 1}: ${BLOCKS[i % 4][0]}`]), [9, 'Reverb']];

/** The parameters of object `key`. */
export function cp1Params({ F, effects, key, view }) {
  const out = [], at = (base, i = 0) => F.blockAt(key, base, i)?.at ?? -1, voiceAt = (d, i) => Math.min(16, d[at('310000', i) + 2]);
  const typeAt = (d, base, i) => { const s = slotOf(null, base); return effects[s].types.get(readValue(d, at(base, i), 6)); }, preAt = (d, i) => { const o = at('311000', i); return PRE_AMP[d[o] << 8 | d[o + 1]]; };
  const partLabel = (off) => LABELS['310000'][off.toString(16)][0];
  /** The names of the settings that a knob can move in its block. */
  const targets = (d, v) => {
    if (v === 9) return REVERB.map((n, i) => (i === 3 && !typeAt(d, '300100', 0)?.params.has(13) ? null : n));
    const p = (v - 1) >> 2, b = (v - 1) & 3; if (v < 1) return [];
    if (b === 0) return PIANO_OF(voiceAt(d, p)).map((o) => o && partLabel(o));
    if (b === 1) { const o = at('311000', p), rows = preAt(d, p); return (PRE_SCREEN[d[o] << 8 | d[o + 1]] ?? [0, 1, 2, 3, 4, 14]).map((i) => (i === null ? null : rows?.[i]?.[0])); }
    const t = typeAt(d, BLOCKS[b][1], p), o = at(BLOCKS[b][1], p); return (SCREEN[d[o]] ?? AMP).map((i) => (i === null ? null : t?.params.get(i)?.label));
  };
  for (const p of F.params(key, view)) {
    const { block: b, off, extra: x } = p, own = (o) => b.at + o, bit = (n, label, k = '') => out.push({ ...p, key: `${p.key}${k}`, label, min: 0, max: 1, options: OFF_ON, control: 'switch', get: (d) => d[p.offset] >> n & 1, set: (d, v) => { d[p.offset] = (d[p.offset] & ~(1 << n)) | (v ? 1 << n : 0); } });
    if (x.bit !== undefined) { bit(x.bit, p.label); continue; }
    if (x.bits) { for (const [n, label] of x.bits) bit(n, label, `_b${n}`); continue; }
    if (x.fx !== undefined) { out.push({ ...p, dynamic: (d) => { const r = typeAt(d, b.base, b.i)?.params.get(x.fx); return r ? { hidden: false, label: r.label, min: r.min, max: r.max, options: r.options, format: r.format, parse: r.parse } : HIDE; } }); continue; }
    if (p.type === 6) { // the speaker amplifiers do not take the sound of the grand pianos
      const all = effects[slotOf(null, b.base)].options, pow = b.base === '313000', set = (d, v) => { if (readValue(d, p.offset, 6) !== v) { writeValue(d, p.offset, 6, v); startEffect(null, null, d, p.offset); } };
      out.push({ ...p, options: all, effectType: slotOf(null, b.base), set, ...(pow ? { dynamic: (d) => ({ options: voiceAt(d, b.i) < 4 ? all.filter(([v]) => v >= 0x3600) : all }) } : {}) });
      continue;
    }
    if (x.pre !== undefined) { out.push({ ...p, dynamic: (d) => { const r = preAt(d, b.i)?.[x.pre]; return r ? { hidden: false, label: r[0], min: r[1], max: r[2], options: r[4], format: r[3]?.show, parse: r[3]?.parse } : HIDE; } }); continue; }
    if (b.base === '311000' && off === PRE_SWITCH) { out.push({ ...p, set: (d, v) => { d[p.offset] = v; d[own(PRE_TWIN)] = v; }, dynamic: (d) => ({ label: preAt(d, b.i)?.on ?? p.label }) }); continue; }
    if (x.voice) { out.push({ ...p, options: voiceOptions, set: (d, v) => { if (d[p.offset] === v) return; d[p.offset] = v; loadVoice(F, d, b.i); } }); continue; }
    if (p.group === 'Piano') {
      const shown = (d) => { const v = voiceAt(d, b.i); return PIANO_OF(v).includes(off) || MORE_OF(v).includes(off); }, quarter = x.quarter ? { min: -16, max: 16, get: (d) => Math.round((d[p.offset] - M) / 4), set: (d, v) => { d[p.offset] = Math.min(127, M + 4 * v); }, format: signed } : {};
      out.push({ ...p, ...quarter, dynamic: (d) => ({ hidden: !shown(d) }) }); continue;
    }
    if (x.lowBand) { out.push({ ...p, dynamic: (d) => ({ min: d[own(3)] ? LOW_PEAK : p.min }) }); continue; }
    if (x.lowShape) { out.push({ ...p, set: (d, v) => { d[p.offset] = v; if (v) d[own(1)] = Math.max(d[own(1)], LOW_PEAK); } }); continue; }
    if (x.fixed) { out.push({ ...p, dynamic: (d) => ({ hidden: d[own(18)] !== 4 }) }); continue; }
    if (x.root) { out.push({ ...p, dynamic: (d) => ({ hidden: !d[own(32)] }) }); continue; }
    if (x.split) { out.push({ ...p, dynamic: (d) => ({ hidden: d[own(14)] !== 1 }) }); continue; }
    if (x.program) { out.push({ ...p, options: range(128).map((i) => [i, String(i + 1)]) }); continue; }
    if (x.number) { out.push({ ...p, input: 'number' }); continue; }
    if (x.knobBlock) { out.push({ ...p, options: knobOptions }); continue; }
    if (x.knobParam) { out.push({ ...p, options: range(6).map((i) => [i, String(i + 1)]), dynamic: (d) => { const v = d[p.offset - 1]; if (!v) return HIDE; const l = targets(d, v).flatMap((n, i) => (n ? [[i, n]] : [])), now = d[p.offset]; return { hidden: false, options: l.some(([i]) => i === now) ? l : [...l, [now, 'no setting']] }; } }); continue; }
    out.push(p);
  }
  // what the unit changes along
  for (const p of out) if (p.block?.base === '313000' || p.extra?.voice) { const set = p.set ?? ((d, v) => { d[p.offset] = v; }); p.set = (d, v) => { const was = Uint8Array.from(d); set(d, v); settlePower(F, was, d); }; }
  // the switch of a card stands first in it
  const cards = new Map(), leads = (p) => p.label === 'Part' || p.label === p.group;
  for (const p of out) { const id = `${p.section}|${p.group}`; cards.set(id, [...(cards.get(id) ?? []), p]); }
  return [...cards.values()].flatMap((l) => [...l.filter(leads), ...l.filter((p) => !leads(p))]);
}

/** The messages of one changed setting. */
export const sendCp1 = (F) => (p, v, d, ctx) => {
  const { at, addr } = p.block, bytes = (from, n) => F.change(ctx, [addr[0], addr[1], addr[2] + from], Array.from(d.subarray(at + from, at + from + n)));
  if (p.extra?.voice) return [bytes(0, 1), bytes(1, 1), bytes(2, 1)]; // bank, then the voice: the unit takes them one by one
  if (p.effectType) return bytes(0, 2);
  return F.sendParam(p, v, d, ctx);
};
