// Clavia Nord Modular (keyboard) and Nord Modular Rack: one OS for both, which only tells their panels apart.
import { makeDef } from './clavia-nordmodular-def.js';

export default makeDef({
  name: 'Nord Modular', slots: 4, banks: 9, engines: 4, micro: false,
  setup: [
    { name: 'Cables', value: 'PC IN and PC OUT', where: 'the two sockets marked PC on the back', need: 'editing.', more: 'The MIDI IN and OUT sockets only play notes and controllers.' },
    { name: 'Memory Protect', value: 'Off', where: 'SYSTEM button, last SYNTH page', need: 'storing.' },
  ],
  coverage: 'Edits the patches of the Nord Modular keyboard and Rack, live in slots A-D: all modules, cables, values, knobs, controllers and morphs. Loads, stores and names all nine banks; opens and saves .pch files; sets the unit\'s own settings. Checked with its own OS in an emulator, not on hardware.',
});
