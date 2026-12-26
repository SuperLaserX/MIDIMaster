// Yamaha A3000: what its pages share about the unit on the cable: the names in it and how it is asked. No DOM. Made for the A3000 by the module of its family.
import { make } from './yamaha-aseries-link.js';
import { A3000 } from './yamaha-aseries-models.js';

export const { BYTES_MS, LISTS, NAME, PROGRAM_MS, SETTLE, ask, askIn, askProgram, busy, catalog, cur, dev, noteBulk, open, sendIn, setCatalog, silent, stillBusy, three, wait } = make(A3000);
