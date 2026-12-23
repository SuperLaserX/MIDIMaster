// Clavia Micro Modular: the modules of the Nord Modular with one slot, one bank, one sound engine and three knobs.
import { makeDef } from './clavia-nordmodular-def.js';

export default makeDef({
  name: 'Micro Modular', slots: 1, banks: 1, engines: 1, micro: true,
  setup: [{ name: 'Cables', value: 'PC IN and PC OUT', where: 'the two sockets marked PC on the back', need: 'editing.', more: 'The MIDI IN and OUT sockets only play notes and controllers.' }],
  coverage: 'Edits the patches of the Micro Modular: all modules, cables, values, knobs, controllers and morphs, live. Loads, stores and names its 99 memories, opens and saves .pch files, and sets the unit\'s own settings.',
});
