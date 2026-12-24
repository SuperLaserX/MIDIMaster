// The Roland Fantom-XR editor with its simulator: tests/helpers/fantom-sim.js.
import def, { _test as T } from '../js/devices/defs/roland-fantom-xr.js';
import { fantomSim } from './helpers/fantom-sim.js';

fantomSim({
  id: 'roland-fantom-xr', model: 'Fantom-XR', def, T,
  names: { patchA2: 'ConcertPiano', performance1: 'Seq:Template' },
  refused: /^Nothing was stored: .*Exclusive Protect.*PC mode.*MENU.*Librarian.*ENTER/,
});
