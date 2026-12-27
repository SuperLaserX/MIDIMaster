// Elektron Analog Heat <-> the shared model of an effect sound (core/mainlib/common.js). A preset carries its own bytes in
// `extra`, so it comes back as it was; another effect gives its distortion and its low and high tone.
import { emptyReport } from '../../core/mainlib/common.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as M from './elektron-heat-data.js';
import { CIRCUITS } from './elektron-heat-params.js';

const FAMILY = 'elektron-analog-heat', X = Object.fromEntries(M.VALUES.map((x) => [x.key, x])), TOP = 0x7f00;
const unit = (d, key) => M.raw(d, X[key]) / TOP, to = (d, key, v) => M.put(d, X[key], Math.round((Math.max(0, Math.min(1, v)) * TOP) / 2) * 2);
export function toCommon(data) {
  const d = M.safeSound(data);
  return { model: 1, kind: 'effect', name: M.nameOf(d), effects: { distortion: { type: CIRCUITS[M.raw(d, X.circuit) >> 8].replace(/ \(.*/, ''), drive: unit(d, 'drive'), level: unit(d, 'wet') } }, extra: { family: FAMILY, model: FAMILY, data: Array.from(d), match: hashBytes(d) } };
}
const WORDS = [[/FUZZ|MUFF/i, 6], [/METAL|HI(GH)?[ -]?GAIN|LEAD|MODERN/i, 7], [/CRUNCH/i, 4], [/CLEAN|BOOST/i, 0], [/SATUR|TAPE|TUBE|WARM/i, 1], [/ENHANC|EXCIT/i, 2], [/OVER|DRIVE|\bOD\b/i, 3], [/DIST|\bDS\b/i, 5]];
/** The circuit nearest to another unit's word for its distortion. */
export const circuitFor = (type) => WORDS.find(([re]) => re.test(String(type ?? '')))?.[1] ?? 5;
export function fromCommon(c, base) {
  const r = emptyReport(), x = c?.extra;
  if (x?.family === FAMILY && Array.isArray(x.data) && x.data.length === M.SOUND_SIZE) { r.mapped.push('Preset (exact)'); return { data: M.safeSound(x.data), report: tidy(r) }; }
  const d = M.initSound(c?.name || 'PRESET'), fx = c?.effects ?? {}, dist = fx.distortion;
  if (!dist || (dist.level ?? 1) <= 0) {
    r.dropped.push('No distortion in the source sound: the preset keeps its settings');
    const o = Uint8Array.from(base ?? d); if (c?.name) M.setName(o, c.name); return { data: o, report: tidy(r) };
  }
  const n = circuitFor(dist.type);
  M.put(d, X.circuit, n << 8); to(d, 'drive', dist.drive ?? 0.5); r.approximated.push(`Distortion: ${CIRCUITS[n]}`, 'Drive');
  if (dist.level !== undefined) { to(d, 'wet', dist.level); r.approximated.push('Distortion level'); }
  const bands = fx.eq?.bands?.filter((b) => Number.isFinite(b.gain)) ?? [];
  if (bands.length) {
    const near = (hz) => bands.reduce((a, b) => (Math.abs(Math.log2((b.hz || 1000) / hz)) < Math.abs(Math.log2((a.hz || 1000) / hz)) ? b : a));
    for (const [key, hz] of [['eqLow', 100], ['eqHigh', 8000]]) to(d, key, 0x4000 / TOP + near(hz).gain / 30);
    r.approximated.push('Equalizer: low and high only');
  }
  for (const [k, label] of [['delay', 'Delay'], ['reverb', 'Reverb'], ['chorus', 'Chorus'], ['modulation', 'Modulation'], ['compressor', 'Compressor']]) if (fx[k] && (fx[k].level ?? 1) > 0) r.dropped.push(`${label}: not in this unit`);
  return { data: M.safeSound(d), report: tidy(r) };
}
