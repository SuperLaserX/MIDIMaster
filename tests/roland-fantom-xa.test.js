// The Roland Fantom-Xa editor with its simulator: tests/helpers/fantom-sim.js.
import def, { _test as T } from '../js/devices/defs/roland-fantom-xa.js';
import { fantomSim } from './helpers/fantom-sim.js';

fantomSim({
  id: 'roland-fantom-xa', model: 'Fantom-Xa', def, T,
  names: { patchA2: 'ConcertPiano', performance1: 'Seq:Template' },
  refused: /^Nothing was stored: .*Librarian page.*MENU.*Utility.*F5 \(Librarian\)/,
});
