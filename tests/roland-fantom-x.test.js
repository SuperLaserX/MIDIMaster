// The Roland Fantom-X editor with its simulator: tests/helpers/fantom-sim.js.
import def, { _test as T } from '../js/devices/defs/roland-fantom-x.js';
import { fantomSim } from './helpers/fantom-sim.js';

fantomSim({
  id: 'roland-fantom-x', model: 'Fantom-X', def, T,
  names: { patchA2: 'ConcertPiano', performance1: 'Seq:Template' },
  refused: /^Nothing was stored: .*Exclusive Protect.*MENU.*Utility.*F4 \(Librarian\)/,
});
