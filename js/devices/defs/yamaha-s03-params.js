// The parameters of the Yamaha S03 as the editor shows them: value texts, waves, voices and effects by name, and what a choice hides (docs/devices/yamaha-s03.md).
import { readValue, writeValue } from './yamaha-motif-format.js';
import { about, choice, ccText, noteText, noteValue } from './yamaha-motif-show.js';
import { WAVES, PRESETS, VOICES, BANKS, DRUM_KITS, SFX_KITS } from './yamaha-s03-data.js';
import { xgPlace } from './yamaha-s03-map.js';
import * as X from './yamaha-s03-xg.js';

const OFF_ON = [[0, 'off'], [1, 'on']], numbered = (n, word = '', from = 0) => Array.from({ length: n }, (_, i) => [from + i, `${word}${i + 1}`]);
export const number3 = (i) => String(i + 1).padStart(3, '0');
const list = (pairs) => ({ options: (min, max) => pairs.filter(([v]) => v >= min && v <= max) });
const CATEGORY = ['--', null, 'Piano', 'Organ', 'Guitar', 'Bass', 'Strings / orchestral', 'Brass', 'Reed / pipe', 'Synth lead', 'Synth pad', 'Synth comping', 'Chromatic percussion', 'Drums', 'Sound effects', 'Musical effects', 'Combination'];
const pan = (zero) => ({ show: (v) => (v === 0 ? zero : v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`), parse: (t) => { const m = /^\s*([LR])\s*(\d+)/i.exec(t); return m ? 64 + (/l/i.test(m[1]) ? -1 : 1) * Number(m[2]) : /^\s*[c0]/i.test(t) ? 64 : new RegExp(`^\\s*${zero}`, 'i').test(t) ? 0 : null; } });
const cc = (more) => ({ options: (min, max) => Array.from({ length: max - min + 1 }, (_, i) => [min + i, more[min + i] ?? ccText(min + i)]) });
export const FORMATS = {
  64: about(64), note: { show: noteText, parse: noteValue }, on: choice(['off', 'on']), one: { show: (v) => String(v + 1), parse: (t) => Number(t) - 1 }, sends: cc({ 96: 'Aftertouch' }), foot: cc({ 96: 'Program +1', 97: 'Program -1' }), cc: cc({}), reset: choice(['hold', 'reset']),
  omni: list([...numbered(16), [16, 'omni']]), channel: list(numbered(16)), receive: { options: () => [...numbered(16), [127, 'off']] }, curve: choice(['normal', 'soft 1', 'soft 2', 'easy', 'wide', 'hard']), offOr: { show: (v) => (v ? String(v) : 'off'), parse: (t) => (/off/i.test(t) ? 0 : Number(t)) },
  tuning: { show: (v) => `${v > 1024 ? '+' : ''}${((v - 1024) / 10).toFixed(1)} cents`, parse: (t) => 1024 + Math.round(10 * parseFloat(t)) }, scaling: choice(['break points', 'table']), panScale: pan('Scale'), panRandom: pan('Random'), pan: pan('Random'), pitchScale: choice(['100%', '50%', '20%', '10%', '5%', '0%']),
  lfoWave: choice(['saw', 'triangle', 'sample & hold']), cents: about(8192), around: about(8192), cents150: { show: (v) => `${v > 64 ? '+' : ''}${(v - 64) * 150} cents`, parse: (t) => 64 + Math.round(parseFloat(t) / 150) }, mono: choice(['mono', 'poly']), assign: choice(['single', 'multi']),
  category: list(CATEGORY.map((t, i) => [i, t]).filter(([, t]) => t)), kit: list([...Object.values(DRUM_KITS), ...Object.values(SFX_KITS)].map((t, i) => [i, t])), connection: choice(['insertion', 'system']), fxPart: { options: () => [...numbered(16, 'Part '), [127, 'off']] }, partMode: choice(['normal', 'drum', 'drum setup 1', 'drum setup 2']),
  level96: { show: (v) => (v === 0 ? '0 (-\u221e dB)' : v === 96 ? '96 (0 dB)' : String(v)), parse: (t) => parseInt(t, 10) }, detune: { show: (v) => `${v > 128 ? '+' : ''}${((v - 128) / 10).toFixed(1)} Hz`, parse: (t) => 128 + Math.round(10 * parseFloat(t)) },
};

// ------------------------------------------------------------------ names
export const SPECIAL = 29; // the first waves are for playing back only: few settings apply to them
const waveNames = WAVES.map((t, i) => [i, `${number3(i)} ${t.replace(':', ': ')}`]);
const plain = (l) => l.map((t) => t.replace(/^\w\w:/, '')), pairs = (s) => new Map(s.split('|').map((t) => { const i = t.indexOf(':'); return [Number(t.slice(0, i)), t.slice(i + 1)]; }));
export const presetNames = plain(PRESETS), gmNames = plain(VOICES);
const others = new Map(Object.entries(BANKS).filter(([lsb]) => lsb !== '0').map(([lsb, s]) => [Number(lsb), pairs(s)]));
/** The voice banks: [bank select MSB, LSB, label, names (program -> name), the object of the library that has its names]. */
export const BANK_LIST = [
  [63, 0, 'Preset', new Map(presetNames.map((n, i) => [i, n]))], [63, 8, 'User', null, 'voice', 8, 128], [63, 40, 'User drums', null, 'drum', 0x28, 2], [127, 0, 'GM/XG drum kits', new Map(Object.entries(DRUM_KITS).map(([p, n]) => [Number(p), n]))], [126, 0, 'XG effect kits', new Map(Object.entries(SFX_KITS).map(([p, n]) => [Number(p), n]))],
  [0, 0, 'GM/XG 000', new Map(gmNames.map((n, i) => [i, n]))], ...[...others].sort((a, b) => a[0] - b[0]).map(([lsb, names]) => [0, lsb, `XG ${String(lsb).padStart(3, '0')}`, names]),
];
const bankValue = (msb, lsb) => msb << 7 | lsb, BANK_OPTIONS = BANK_LIST.map(([m, l, t]) => [bankValue(m, l), t]);
function programs(bank, ctx, now) {
  const b = BANK_LIST.find((x) => bankValue(x[0], x[1]) === bank), l = [];
  if (b && !b[3]) for (let i = 0; i < b[6]; i++) { const n = ctx?.names?.[b[4]]?.get?.(`${b[5]}:${i}`); l.push([i, n ? `${number3(i)} ${n}` : number3(i)]); }
  else if (b) for (const [i, n] of [...b[3]].sort((x, y) => x[0] - y[0])) l.push([i, `${number3(i)} ${n}`]);
  else l.push(...numbered(128).map(([i]) => [i, number3(i)]));
  return now === undefined || l.some(([i]) => i === now) ? l : [...l, [now, number3(now)]];
}

// ------------------------------------------------------------------ effects
export const SLOT = { 300100: 'reverb', 300120: 'chorus', 300140: 'variation', 400010: 'variation' };
const typeAt = (slot, d, at) => X.EFFECT_TYPES[slot].find((t) => t[0] === d[at] && t[1] === d[at + 1]) ?? null;
export const typeOptions = (slot) => X.EFFECT_TYPES[slot].map((t) => [t[0] << 7 | t[1], t[2]]);
/** The settings an effect starts with, put into the block at `at`. */
export function startEffect(slot, d, block) {
  const t = typeAt(slot, d, block.at);
  if (t) for (const [off, type, , , , , , , x] of block.rows) if (x?.fx !== undefined) writeValue(d, block.at + off, type, X.startOf(slot, t, x.fx));
  return d;
}

// ------------------------------------------------------------------ parameters
export function s03Params({ F, key, view }) {
  const out = [];
  for (const p of F.params(key, view)) {
    const { block: b, off, extra: x } = p, own = (o) => b.at + o, slot = SLOT[b.base];
    if (x.elements) { for (let n = 0; n < 4; n++) out.push({ ...p, key: `${p.key}_b${n}`, label: `Element ${n + 1}`, min: 0, max: 1, options: OFF_ON, control: 'switch', get: (d) => d[p.offset] >> n & 1, set: (d, v) => { d[p.offset] = (d[p.offset] & ~(1 << n)) | (v ? 1 << n : 0); } }); continue; }
    if (x.type) { out.push({ ...p, options: typeOptions(slot), control: 'list', relayout: true, effectType: slot, dynamic: (d) => { const v = readValue(d, p.offset, 1); return typeAt(slot, d, p.offset) ? {} : { options: [...typeOptions(slot), [v, `Type ${v >> 7}/${v & 127}`]] }; }, set: (d, v) => { if (readValue(d, p.offset, 1) === v) return; writeValue(d, p.offset, 1, v); startEffect(slot, d, b); } }); continue; }
    if (x.fx !== undefined) { out.push({ ...p, dynamic: (d) => { const t = typeAt(slot, d, b.at), r = t && X.fxParam(slot, t, x.fx); return r ? { hidden: false, label: r.label, min: r.min, max: r.max, options: r.options, format: r.format, parse: r.parse } : { hidden: true }; } }); continue; }
    if (x.bank) { out.push({ ...p, options: BANK_OPTIONS, control: 'list', relayout: true, loads: true, dynamic: (d) => { const v = readValue(d, p.offset, 1); return { options: BANK_OPTIONS.some(([o]) => o === v) ? BANK_OPTIONS : [...BANK_OPTIONS, [v, `Bank ${v >> 7}/${v & 127}`]] }; }, set: (d, v) => { writeValue(d, p.offset, 1, v); const l = programs(v); if (!l.some(([i]) => i === d[own(2)])) d[own(2)] = l[0][0]; } }); continue; }
    if (x.program) { out.push({ ...p, options: programs(0), control: 'list', loads: true, dynamic: (d, ctx) => ({ options: programs(readValue(d, own(0), 1), ctx, d[p.offset]) }) }); continue; }
    if (x.mode) { out.push({ ...p, loads: true, relayout: true }); continue; }
    if (x.wave) { out.push({ ...p, options: waveNames, relayout: true, help: 'The first 29 waves (@) are for voices that come with the unit: only their limits, note shift and pitch scaling can be set.' }); continue; }
    if (x.kit) { out.push({ ...p, help: 'The kit whose sounds the keys play.', relayout: true }); continue; }
    if (x.connection) { out.push({ ...p, relayout: true, help: 'Insertion: the effect works on one part. System: every part sends to it.' }); continue; }
    let q = p;
    if (x.down) { const half = x.down === 127; q = { ...p, min: 0, max: x.down, get: (d) => x.down - (readValue(d, p.offset, 1) >> (half ? 1 : 0)), set: (d, v) => writeValue(d, p.offset, 1, half ? (v === 0 ? 255 : 2 * (x.down - v)) : x.down - v) }; } // the unit counts it down
    else if (x.twos) q = { ...p, min: -128, max: 127, get: (d) => { const v = readValue(d, p.offset, 1); return v > 127 ? v - 256 : v; }, set: (d, v) => writeValue(d, p.offset, 1, v & 255) };
    else if (x.number) q = { ...p, input: 'number' };
    else if (x.flag) q = { ...p, relayout: true };
    if (b.base === '300140' && ['Return', 'Pan', 'To reverb', 'To chorus'].includes(p.label)) { out.push({ ...q, help: 'Used when the effect is connected as a system effect.' }); continue; }
    if (b.base === '410000' && !x.always) out.push({ ...q, dynamic: (d) => ({ hidden: readValue(d, own(2), 1) < SPECIAL || (x.point !== undefined && d[own(x.point)] === 1) }) }); // (own(2): the wave)
    else out.push(b.base === '420000' ? { ...q, dynamic: (d) => ({ hidden: readValue(d, F.blockAt(key, '410000', b.i).at + 2, 1) < SPECIAL }) } : q);
  }
  return out;
}

/** The messages of one changed setting. The S03 takes effects and parts of a Multi as XG messages only. */
export const sendS03 = (F) => (p, v, d, ctx) => {
  const { block: b, off } = p, xg = b.base === '300100' || b.base === '300120' || b.base === '300140' || b.base === '310000';
  const one = (o, n) => { const bytes = Array.from(d.subarray(b.at + o, b.at + o + n)); return xg ? X.xgSet(ctx, xgPlace(b, o), bytes) : F.change(ctx, [b.addr[0], b.addr[1], b.addr[2] + o], bytes); };
  if (p.effectType) return [one(0, 2), ...b.rows.filter((r) => r[8]?.fx !== undefined && X.fxParam(p.effectType, X.EFFECT_TYPES[p.effectType].find((t) => t[0] === d[b.at] && t[1] === d[b.at + 1]) ?? [], r[8].fx)).map((r) => one(r[0], r[1] ? 2 : 1))]; // the type, then the settings the editor shows for it
  if (b.base === '310000' && off <= 2) return [one(0, 1), one(1, 1), one(2, 1)]; // a bank counts when the program follows
  return one(off, p.size);
};
