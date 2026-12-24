// V-Synth GT <-> the shared sound models (core/mainlib/common.js). A tone is the V-Synth's patch with more around it, so
// the V-Synth's translator serves it under the GT's names (T-FX for MFX, Waveform for the V-Synth's "Wavefrom"); zone 1
// carries the sound. A patch is a performance of two parts, Upper and Lower.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import { vsTranslator } from './roland-vsynthxt-translate.js';
import { CATEGORY_IDS, FROM_CATEGORY } from './roland-vsynthxt.js';
import { TONE } from './roland-vsynthgt-fw.js';
import { toneBuilt, patchBuilt, pOf, slotOf, nameOf } from './roland-vsynthgt-core.js';
import { initTone, initPatch, setName } from './roland-vsynthgt-init.js';

const ID = 'roland-vsynth-gt', PATCH_FAMILY = 'roland-vsynth-gt-patch';
const xtName = (n) => n.replace('Waveform', (w) => (/^OSC/.test(n) ? 'Wavefrom' : w)).replace(/^T-FX/, 'MFX');
const shadow = { ...toneBuilt, params: toneBuilt.params.filter((p) => !p.unused && /_\d+$/.test(p.key)).map((p) => ({ ...p, name: xtName(p.name) })) };
const T = vsTranslator({ built: shadow, defaults: initTone, fxSlot: (kind, n, t) => slotOf(TONE, kind, n, t), FX: TONE.FX, FX_BLOCKS: TONE.FX_BLOCKS, nameOf, model: 'roland-vsynth-xt' });

const at = (name) => pOf(toneBuilt, 'sw', name);
const SPECIAL = [['AP-Synthesis Switch', 'aps'], ['Vocal Designer Switch', 'vocal']];
export function toneToCommon(d) {
  const c = T.patchToCommon(d);
  c.extra.model = ID;
  return c;
}
export function toneFromCommon(c, base) {
  const out = T.patchFromCommon(c, base);
  // the sound is in zone 1: the AP-Synthesis and Vocal Designer parts of the tone below it stay silent
  for (const [name] of SPECIAL) writeParam(out.data, at(name), 0);
  writeParam(out.data, at('Vocal Designer Structure Switch'), 0);
  return out;
}

// ------------------------------------------------------------------ patches
const rowOf = (i) => { const g = (n) => pOf(patchBuilt, `p${i}`, n); return { on: g('Receive Switch'), lsb: g('Tone Bank Select LSB (CC# 32)'), pc: g('Tone Program Number (PC)'), level: g('Tone Level'), pan: g('Tone Pan'), low: g('Key Range Min'), high: g('Key Range Max') }; };
const ROWS = [rowOf(0), rowOf(1)];
export function patchToCommon(d) {
  return {
    model: COMMON_MODEL, kind: 'performance', keyMode: 'layer', name: nameOf(d).trimEnd(),
    parts: ROWS.map((r, i) => {
      const g = (k) => readParam(d, r[k]);
      return { role: i ? 'Lower' : 'Upper', on: !!g('on'), channel: 0, program: { number: g('lsb') * 128 + g('pc') }, level: g('level') / 127, pan: clamp(g('pan') - 64, -63, 63) / 63, transpose: 0, low: g('low'), high: g('high') };
    }),
    extra: { family: PATCH_FAMILY, model: ID, patch: toBase64(d), match: hashBytes(d.subarray(12)) },
  };
}
export function patchFromCommon(c, base) {
  const r = emptyReport(), mine = c?.extra?.family === PATCH_FAMILY && c.extra.patch ? fromBase64(c.extra.patch) : null;
  if (mine?.length === patchBuilt.size) { r.mapped.push('The whole patch'); return { data: Uint8Array.from(mine), report: r }; }
  const d = base?.length === patchBuilt.size ? Uint8Array.from(base) : initPatch();
  const parts = (c?.parts || []).filter(Boolean);
  if (typeof c?.name === 'string' && c.name) setName(d, c.name);
  ROWS.forEach((row, i) => {
    const q = parts[i], set = (k, v) => { if (typeof v === 'number' && !Number.isNaN(v)) writeParam(d, row[k], clamp(v, row[k].min, row[k].max)); };
    if (parts.length) set('on', q && q.on !== false ? 1 : 0);
    if (!q) return;
    if (q.level !== undefined) set('level', q.level * 127);
    if (q.pan !== undefined) set('pan', 64 + q.pan * 63);
    set('low', q.low); set('high', q.high);
    if (q.transpose) r.dropped.push(`Transpose of part ${i + 1}`);
  });
  if (parts.length > 2) r.dropped.push(`${parts.length - 2} part(s): a V-Synth GT patch has 2`);
  if (parts.length) { r.mapped.push('Switch, level, pan and key range of each part'); r.approximated.push('Select the tone of each part: the numbers of another model do not apply'); }
  if (parts.some((q) => q.channel !== undefined && q.channel !== parts[0].channel)) r.dropped.push('MIDI channels: both parts of the V-Synth GT are on one channel');
  return { data: d, report: tidy(r) };
}

export const categoryOf = (p) => (d) => CATEGORY_IDS[readParam(d, p)] || 'none';
export const setCategoryOf = (p) => (d, id) => { if (FROM_CATEGORY[id] !== undefined) d[p.offset] = FROM_CATEGORY[id]; };
