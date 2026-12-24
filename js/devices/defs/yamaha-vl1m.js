// Yamaha VL1-m Virtual Acoustic Tone Generator (OS V2): the VL1 without a keyboard, with a program change table, built from Yamaha's MIDI
// document for the VL1, VL1-m and VL7 Version 2. No firmware of it was at hand: docs/devices/yamaha-vl7.md.

import { vlEditor } from './yamaha-vl1-editor.js';

export default vlEditor({
  id: 'yamaha-vl1m', name: 'VL1-m', elements: 2, banks: 8, table: true,
  without: [20, 22, 27, 28, 30, 31, 32, 33, 34, 35], // the keyboard, its curves, wheels and pedals
});
