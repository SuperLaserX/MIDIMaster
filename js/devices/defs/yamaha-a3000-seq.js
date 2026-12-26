// Sequences of the Yamaha A3000: its record (SQ) as a Standard MIDI File and back. No DOM. docs/devices/yamaha-a3000.md. Made for the A3000 by the module of its family.
import { make } from './yamaha-aseries-seq.js';
import { A3000 } from './yamaha-aseries-models.js';

export const { TEMPO, eventsOf, fromMidi, readMidi, toMidi } = make(A3000);
