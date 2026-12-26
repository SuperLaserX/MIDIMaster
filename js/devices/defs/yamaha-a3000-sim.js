// Demo mode of the Yamaha A3000 editor: answers as its OS 2.00 does (docs/devices/yamaha-a3000.md). Made for the A3000 by the module of its family.
import { make } from './yamaha-aseries-sim.js';
import { A3000 } from './yamaha-aseries-models.js';

export const { simulator } = make(A3000);
