// The floppy disks of the Roland S-760 as WAV files and back (roland-dj70-disk.js has the format), and the page for them. Read from what
// its system 2.24 saves and loads in an emulator (tools/roland/s760/check_s760.mjs disks).
import * as B from './roland-dj70-data.js';
import * as S from './roland-s760-data.js';
import { diskKit } from './roland-dj70-disk.js';
import { diskPage } from './roland-dj70-disk-page.js';

const D = { ...B, ...S.KIT, WAVE_AT: 0x10000, RATES: S.KIT.rates, initPerf: S.initPerf, initPatch: S.initPatch, initPartial: S.initPartial };
export const disk = diskKit({ D, model: 'S-760', format: 'roland-s760-disk', s770: true });
export const diskSamples = diskPage({ disk, D, load: 'Disk Load, target Volume' });
