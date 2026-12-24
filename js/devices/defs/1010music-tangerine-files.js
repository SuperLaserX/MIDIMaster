// 1010music nanobox Tangerine: its presets as the editor holds them (1010music-box-files.js, shared with the Blackbox), with the places and
// rules of its own OS 1.2.28: 8 pads, 16 sequences, delay and reverb. docs/devices/1010music-nanobox.md.
import { boxFormat } from './1010music-box-files.js';
import { CELLS } from './1010music-tangerine-data.js';

const FX = ['delay', 'reverb'], ASSETS = 576;
export const MODEL = {
  unit: 'Tangerine', CELLS, PADS: 8, SEQS: 16, LAYERS: 1, SECTIONS: 0,
  SOURCES: ['lfo1', 'velocity', 'key', 'aftertouch', 'pitchbend', 'modwheel', 'keytrig', 'midivol', 'midipan', 'macrox', 'macroy', 'midicc'],
  // its loader: any version is taken; Granular pads become Sample; a pad without a file is a new one; slices in order, each once; the four
  // layers of a Blackbox sequence run together
  anyVersion: true, modes: 3, sampleNeedsFile: true, sortSlices: true, padNotes: true, seqsJoin: true,
  /** Cells outside its grid are passed over by the unit: they stay in the file. */
  placeOf(c, attr) {
    const type = c.attrs.get('type'), layer = attr(c, 'layer'), row = attr(c, 'row'), col = attr(c, 'column');
    if (type === 'song') return ['song', 0];
    if (type === 'asset') return row < ASSETS ? ['zone', row] : null;
    if (layer === 0 && (type === 'sample' || type === 'samtempl')) return row < 2 && col < 4 ? ['pad', row * 4 + col] : null;
    if (layer === 1 && type === 'noteseq') return row < 4 && col < 4 ? ['seq', row * 4 + col] : null;
    if (layer === 3 && FX[row] === type) return [type, 0];
    return null;
  },
  check(c, attr) { if (['row', 'column', 'layer'].some((k) => attr(c, k) < 0)) throw new Error('This preset file is damaged: it has cells at places below 0.'); },
  write({ pad, seq, effect, unshown }) {
    for (let col = 0; col < 4; col++) for (let row = 0; row < 2; row++) pad(row * 4 + col, { row, column: col, layer: 0 });
    for (let q = 0; q < 16; q++) seq(q, { row: q >> 2, column: q & 3, layer: 1, seqsublayer: q });
    FX.forEach(effect);
    unshown({ row: 2, layer: 3 }, 'null');
    for (const row of [3, 4]) unshown({ row, layer: 3 }, 'samtempl');
  },
};
export const FORMAT = boxFormat(MODEL);
