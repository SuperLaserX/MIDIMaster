// The memory of the Roland S-760 (system 2.24). It is that of the SP-700 (roland-sp700-data.js) with one patch setting more, two sampling
// rates more, page marks of its own, and samples that begin at 10000h of the wave memory. Read from its own system, run in an emulator (tools/roland/s760);
// docs/devices/roland-s760.md.
import * as B from './roland-dj70-data.js';
import * as SP from './roland-sp700-data.js';

export * from './roland-sp700-data.js';
const { volume, perf, ext, patch, partial, sample } = SP.REGION;
/** The last six come only with a SysDump, which is started on the unit: it takes them, but answers a request for them with zeros. */
export const REGION = { volume, perf, ext, patch, partial, sample, quick: SP.REGION.quick, ids: SP.REGION.ids, tname: SP.REGION.tname, preset: SP.REGION.preset, tdata: SP.REGION.tdata, marks: { at: 0x10c000, size: 0xfc0, count: 1 } };
export const KIT = B.sampleKit(0x10000, { key: 60, last: [0, 0], rates: B.MORE_RATES });
const P = B.make('common'), at = SP.PATCH_PARAMS.findIndex((p) => p.key === 'program') + 1;
export const PATCH_PARAMS = [...SP.PATCH_PARAMS.slice(0, at), P('Patch', 0xfd, 'oneShot', 'One shot', { options: B.list('Off', 'On'), help: '1Shot Mode on the unit' }), ...SP.PATCH_PARAMS.slice(at)];
export const SAMPLE_PARAMS = B.sampleParams(false, KIT);
export const initSample = (name = 'INIT SAMPLE', ...more) => { const d = KIT.initSample(name, ...more); if (name === null) d.set(SP.initSample(null).subarray(0, SP.NAMELEN)); return d; };
/** The pan filter of a new performance is D on all channels here. */
export const initPerf = (name = 'INIT PERF') => { const d = SP.initPerf(name); d.fill(0xff, SP.MAIN + 0x62, SP.MAIN + 0x64); return d; };
