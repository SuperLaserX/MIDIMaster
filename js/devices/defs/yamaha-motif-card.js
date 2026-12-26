// Yamaha Motif ES line: what the card files of one unit hold and what the editor does with them, from the unit's description
// (yamaha-motif-es-card.js ...). No screens: those are in yamaha-motif-card-ui.js.

import * as FILES from './yamaha-motif-files.js';
import * as SETUP from './yamaha-motif-setup.js';
import * as SAMPLES from './yamaha-motif-samples.js';
import * as ARPS from './yamaha-motif-arps.js';
import { motifWork } from './yamaha-motif-work.js';

/**
 * unit: what motifFiles and motifWork take (yamaha-motif-files.js, yamaha-motif-work.js), arpeggioForm: the functions for other user arpeggios (as motifArps), and texts: file: the name of a file without one, offline: what no
 *   MIDI message carries, rest: what the file with everything holds beside songs and patterns, media, types: the types of LOAD.
 */
export function motifCard(unit) {
  const F = { ...FILES, ...FILES.motifFiles(unit) }, S = { ...SETUP, ...SETUP.motifSetup(unit) }, A = { ...ARPS, ...(unit.arpeggioForm ?? ARPS.motifArps)(unit) }, SMP = { ...SAMPLES, ...SAMPLES.motifSamples(unit, F) };
  return { unit, F, S, A, SMP, W: motifWork(unit, { F, S, A, SMP }) };
}
