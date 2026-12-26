// A layer of the JD-08 in the shared sound model (core/mainlib/common.js). It has the values of a JD-800 tone, so the translator of
// the JD-800 does the work: a layer is tone A of a JD-800 patch with one tone. The way of the numbers over the controllers 0-127 is an
// estimate (even over the range of the panel): no document gives it. docs/devices/roland-jd08.md.
import jd800 from './roland-jd800.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { hashBytes, tidy } from './translate-helpers.js';

const FAMILY = 'roland-jd08', patch = jd800.objects.find((o) => o.key === 'patch');
/** [key here, name in the JD-800's tone] */
const SAME = [
  ['wave', 'WG waveform'], ['coarse', 'WG pitch coarse'], ['fine', 'WG pitch fine'], ['random', 'WG pitch random'], ['pitchKey', 'WG key follow'], ['pitchLfo1', 'WG LFO1 depth'], ['pitchLfo2', 'WG LFO2 depth'],
  ...[['pL0', 'level 0'], ['pT1', 'time 1'], ['pL1', 'level 1'], ['pT2', 'time 2'], ['pT3', 'time 3'], ['pL2', 'level 2'], ['pKey', 'time key follow']].map(([k, l]) => [k, `P-ENV ${l}`]),
  ['mode', 'TVF mode'], ['cutoff', 'TVF cutoff freq'], ['reso', 'TVF resonance'], ['tvfEnv', 'TVF ENV depth'], ['tvfKey', 'TVF cutoff key follow'], ['tvfLfo', 'TVF LFO select'], ['tvfDepth', 'TVF LFO depth'],
  ...['F', 'A'].flatMap((e) => ['T1:time 1', 'L1:level 1', 'T2:time 2', 'L2:level 2', 'T3:time 3', 'S:sustain level', 'T4:time 4', 'L4:level 4', 'Key:time key follow'].map((x) => x.split(':')).filter(([k]) => e === 'F' || k !== 'L4').map(([k, l]) => [`${e.toLowerCase()}${k}`, `${e}-ENV ${l}`])),
  ['level', 'TVA level'], ['bias', 'TVA bias direction'], ['biasPoint', 'TVA bias point'], ['biasLevel', 'TVA bias level'], ['tvaLfo', 'TVA LFO select'], ['tvaDepth', 'TVA LFO depth'],
  ...[1, 2].flatMap((n) => [['wave', 'waveform'], ['offset', 'offset'], ['key', 'key trigger'], ['rate', 'rate'], ['delay', 'delay'], ['fade', 'fade']].map(([k, l]) => [`l${n}${k}`, `LFO${n} ${l}`])),
];
const tone = SAME.map(([key, label]) => { const p = patch.params.find((x) => x.section === 't0' && x.label === label); if (!p) throw new Error(`JD-08: no ${label} in the JD-800`); return [key, p]; });
const PATCH_ONLY = /^(Solo|Legato|Unison|Portamento|Bender|Patch|Octave|Aftertouch)/i; // on the Patch page
/** The filters count the other way round, the waves from 1. */
const there = (key, v, here, p) => (key === 'mode' ? 2 - v : key === 'wave' ? Math.max(0, v - 1) : here.options ? v : p.min + Math.round(v * (p.max - p.min) / 127));
const back = (key, v, here, p) => (key === 'mode' ? 2 - v : key === 'wave' ? Math.min(108, v + 1) : here.options ? v : Math.round((v - p.min) * 127 / (p.max - p.min)));

export function jd08Layer({ T, page, init }) {
  /** As a JD-800 patch whose tone A is the layer. */
  const asPatch = (d) => {
    const x = patch.init(); for (const [i, l] of ['A', 'B', 'C', 'D'].entries()) writeParam(x, patch.params.find((p) => p.section === 'common' && p.label === `Tone ${l}`), i ? 0 : 1);
    writeParam(x, patch.params.find((p) => p.section === 't0' && p.label === 'WG source'), 0);
    for (const [key, p] of tone) { const h = T.by.get(key); writeParam(x, p, there(key, readParam(d, h), h, p)); }
    return x;
  };
  return {
    toCommon: (d) => ({ ...patch.toCommon(asPatch(d)), name: page.name(d), voice: { mode: 'poly' }, extra: { family: FAMILY, model: FAMILY, layer: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) } }),
    fromCommon(c, base) {
      const own = c?.extra?.family === FAMILY && c.extra.layer ? fromBase64(c.extra.layer) : null, size = page.size;
      if (own?.length === size) return { data: own, report: { mapped: ['the whole layer'], approximated: [], dropped: [] } };
      const d = Uint8Array.from(base?.length === size ? base : init()), { data, report } = patch.fromCommon(c, asPatch(d));
      for (const [key, p] of tone) { const h = T.by.get(key); writeParam(d, h, back(key, readParam(data, p), h, p)); }
      report.mapped = report.mapped.filter((x) => !PATCH_ONLY.test(x));
      if (c?.voice?.portamento?.on || /mono|legato|unison/.test(c?.voice?.mode)) report.dropped.push('solo, unison and portamento: set them on the Patch page');
      if (readParam(data, patch.params.find((p) => p.section === 't0' && p.label === 'WG source'))) report.dropped.push('a wave of a card');
      if ((c?.osc ?? []).filter((o) => o?.wave && o.level !== 0).length > 1) report.dropped.push('the other oscillators: a layer has one');
      report.approximated.push('values to the steps of the controllers');
      page.nameField.set(d, String(c?.name ?? ''));
      return { data: d, report: tidy(report) };
    },
  };
}
