// The Roland Fantom-S editor with its simulator: tests/helpers/fantom-sim.js.
import def, { _test as T } from '../js/devices/defs/roland-fantom-s.js';
import { fantomSim } from './helpers/fantom-sim.js';

fantomSim({
  id: 'roland-fantom-s', model: 'Fantom-S', def, T, mfx: 78,
  names: { patchA2: 'ConcertPiano', performance1: 'Seq:Template' },
  refused: /^Nothing was stored: .*Librarian page.*MENU.*Librarian.*ENTER/,
});
