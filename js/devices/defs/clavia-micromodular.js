// Clavia Micro Modular: the modules of the Nord Modular with one slot, one bank, one sound engine and three knobs.
import { makeDef } from './clavia-nordmodular-def.js';

export default makeDef({
  name: 'Micro Modular', slots: 1, banks: 1, engines: 1, micro: true,
  setup: [{ name: 'Cables', value: 'PC IN and PC OUT', where: 'the two sockets marked PC on the back', need: 'editing.', more: 'The MIDI IN and OUT sockets only play notes and controllers.' }],
  coverage: 'Edits the patches of the Micro Modular, live: all modules, cables, values, knobs, controllers and morphs. Loads, stores and names its 99 memories; opens and saves .pch files; sets the unit\'s own settings. Built from the manual and the Nord Modular\'s OS: its own update file is encrypted. Not checked on hardware.',
});
