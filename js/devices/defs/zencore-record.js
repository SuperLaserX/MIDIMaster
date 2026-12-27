// A ZEN-Core tone as Roland's sound files and the engine's memory hold it (a 1,632-byte record, little-endian) and as
// SysEx carries it (zencore-layout.js), one from the other. Places read from the engine's own parameter table (MV-1
// 1.82, name, offset and size of every setting); checks: docs/devices/roland-mv1.md, "SVZ files".
//
//   const R = toneRecord(Z);   R.toTone(record) -> { data, wrong: [names of settings outside the engine's range] }
//                              R.toRecord(data) -> Uint8Array(RECORD_SIZE)
//   needsOf(Z, data, model)    what the tone needs that an instrument may not have: [{ kind, text }]

import { BLOCKS } from './zencore-data.js';
import { WAVES } from './zencore-waves-more.js';


export const RECORD_SIZE = 0x660;
const MFX_AT = 0x40;
/**
 * Per block: where partial 1's part starts, the step to the next partial's, and for each row of BLOCKS (zencore-data.js)
 * its offset there; w: two bytes, -: reserved, not in the record.
 */
const AT = {
  common: [0x0, 0, '16 - 20 21 24 25 26 27 28 29 30 31 32 33 34 35 37 38w 40 41 42 43 - - - - 48 49'],
  pmt: [0x94, 0, '0 1 4 8 9 10 11 12 13 14 15 16 20 21 22 23 24 25 26 27 28 32 33 34 35 36 37 38 39 40 44 45 46 47 48 49 50 51'],
  partial: [0xc8, 124, '0 2 3 4w 6 7 8 9 10 11 12 13 14w 16 17 18 19 20 21 22 23 24w 26w 28w 30 31 32 33 34w 36 37 40w 42w 44 45 46w 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 65 66 67 68 72 73 74 75 76 77 78 79 80 84 85 86 87 88 89 90 91 92 96 97 98 99 100 101 102 103 104 108 109 110 111 112'],
  penv: [0x2b8, 24, '0 1 2 3 4w 6w 8w 10w 12w 14w 16w 18w 20w 22'],
  fenv: [0x318, 24, '0 1 2 3 4 6w 8w 10w 12w 14w 16w 18w 20w 22w'],
  aenv: [0x378, 16, '0 1 2w 4w 6w 8w 10w 12w 14w'],
  lfo: [0x3b8, 104, `0 1 2 3 4w 6 7 8w 10 11 12w ${seq(14, 55)} 56w 58 59 60w 62 63 64w ${seq(66, 103)}`],
  eq: [0x558, 16, '0w 2w 4w 6w 8w 10w 12 13'],
  syncom: [0x598, 0, '0 1 2 4 5 6 7 8'],
  synpmt: [0x5ac, 0, '0 1 4 5 6 7 8 9 12w 14w 16 17 18 19 20 21 22'],
  synpart: [0x5d0, 36, '0 1 2w 4 5 6 7 8w 10 11 12 13 14 15 16 17 18 19 20 21 22 23'],
};
function seq(a, b) { return Array.from({ length: b - a + 1 }, (_, i) => a + i).join(' '); }

/** Every setting's place in the record: [{ name, sx, n (nibbles, 1: a byte), bias, lo, hi, at, wide }]. sx: offset in the tone. */
function fields(L) {
  const out = [];
  for (const b of L.blocks) {
    if (b.key === 'mfx') {
      const f = (name, sx, n, bias, lo, hi, at) => out.push({ name: `MFX ${name}`, sx: b.off + sx, n, bias, lo, hi, at: MFX_AT + at, wide: n > 1 });
      ['Type', 'Switch', 'Chorus send', 'Reverb send'].forEach((s, i) => f(s, i, 1, 0, 0, 127, i));
      for (let i = 0; i < 4; i++) { f(`Source ${i + 1}`, 4 + 2 * i, 1, 0, 0, 127, 4 + 2 * i); f(`Sens ${i + 1}`, 5 + 2 * i, 1, 64, -63, 63, 5 + 2 * i); f(`Destination ${i + 1}`, 12 + i, 1, 0, 0, 127, 12 + i); }
      for (let i = 0; i < 32; i++) f(`Parameter ${i + 1}`, 16 + 4 * i, 4, 32768, -20000, 20000, 16 + 2 * i);
      continue;
    }
    const [base, step, list] = AT[b.key];
    const at = list.split(' ');
    BLOCKS[b.key][1].forEach(([o, n, bias, name, , lo, hi], i) => {
      if (at[i] === '-') return;
      out.push({ name: b.part === null ? name : `Partial ${b.part + 1} ${name}`, sx: b.off + o, n, bias, lo, hi, at: base + step * (b.part ?? 0) + parseInt(at[i], 10), wide: at[i].endsWith('w') });
    });
  }
  return out;
}

export function toneRecord(Z) {
  const F = fields(Z.tone);
  // the engine counts Portamento Curve Type from 0, some models' SysEx from 1
  const curve = Z.tone.byKey.get('c_portamento_curve_type')?.offset;
  const shift = Z.options.portamentoCurve[0];
  return {
    fields: F,
    toTone(record) {
      const v = new DataView(record.buffer, record.byteOffset, RECORD_SIZE);
      const d = new Uint8Array(Z.tone.size);
      const wrong = [];
      for (let i = 0; i < 16; i++) d[i] = record[i] >= 32 && record[i] < 127 ? record[i] : 32;
      for (const f of F) {
        const x = f.wide ? (f.lo < 0 ? v.getInt16(f.at, true) : v.getUint16(f.at, true)) : f.lo < 0 ? v.getInt8(f.at) : v.getUint8(f.at);
        if (x < f.lo || x > f.hi) wrong.push(f.name);
        const s = Math.max(f.lo, Math.min(f.hi, x)) + f.bias + (f.sx === curve ? shift : 0);
        for (let k = 0; k < f.n; k++) d[f.sx + k] = f.n > 1 ? (s >> (4 * (f.n - 1 - k))) & 15 : s & 127;
      }
      return { data: d, wrong };
    },
    toRecord(data) {
      const r = new Uint8Array(RECORD_SIZE);
      const v = new DataView(r.buffer);
      r.set(data.subarray(0, 16));
      for (const f of F) {
        let s = 0;
        for (let k = 0; k < f.n; k++) s = f.n > 1 ? s * 16 + (data[f.sx + k] & 15) : data[f.sx];
        const x = s - f.bias - (f.sx === curve ? shift : 0);
        if (f.wide) v.setInt16(f.at, x, true); else v.setInt8(f.at, x);
      }
      return r;
    },
  };
}

// ------------------------------------------------------------------ what a tone needs
/** Names of the engine's models by the number a tone's model part starts with (as the Juno-X and Jupiter-X store them). */
export const MODEL_NAMES = { 1: 'JUPITER-8', 2: 'JX-8P', 3: 'JUNO-106', 4: 'SH-101', 5: 'JUNO-60' };
export const modelText = (n) => (MODEL_NAMES[n] ? `the ${MODEL_NAMES[n]} model` : `a sound model (number ${n})`);

/**
 * What a tone uses beyond the engine's own waves and effects: [{ kind: 'model' | 'exp' | 'sample' | 'wave' | 'mfx', text }].
 * model: the model number of a file's tone (0: none). Partials that are off are left out.
 */
export function needsOf(Z, data, model = 0) {
  const g = (k) => { const p = Z.tone.byKey.get(k); let v = 0; if (p.nibbles) for (let i = 0; i < p.nibbles; i++) v = v * 16 + (data[p.offset + i] & 15); else v = data[p.offset]; return v - (p.bias || 0); };
  const out = new Map();
  const add = (kind, text) => out.set(text, { kind, text });
  if (model) add('model', modelText(model));
  for (const p of [1, 2, 3, 4]) {
    if (!g(`p${p}_partial_switch`) || g(`p${p}_osc_type`) !== 0) continue;
    const [type, id, l, r] = ['type', 'id'].map((k) => g(`p${p}_wave_group_${k}`)).concat(g(`p${p}_wave_l`), g(`p${p}_wave_r`));
    if (!l && !r) continue;
    if (type === 1) add('exp', id > 1000 && id < 2000 ? `wave expansion EXZ${String(id - 1000).padStart(3, '0')}` : `wave expansion ${id}`);
    else if (type > 1) add('sample', 'samples of the unit it was made on');
    else if (!Z.options.waves.includes(id)) add('wave', `waves this editor does not know (group ${id})`);
    else if (Math.max(l, r) > WAVES[id].length) add('wave', `newer waves (group ${id}, ${Math.max(l, r)})`);
  }
  const mfx = data[Z.tone.block('mfx').off];
  if (mfx >= Z.mfxTypes.length) add('mfx', `a newer effect (MFX ${mfx})`);
  return [...out.values()];
}
