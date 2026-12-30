// Korg Pa300 arranger (2013; program read: OS 2.1.1). It takes settings and sends none: korg-pa.js. Notes: docs/devices/korg-pa300.md.
import { paArranger } from './korg-pa.js';
import * as D from './korg-pa300-data.js';
import * as FX from './korg-pa300-fx-data.js';

export default paArranger({
  id: 'korg-pa300', name: 'Pa300', member: [0x35, 0], styles: D.STYLES, sounds: D.SOUNDS, kits: D.KITS, fx: FX,
  coverage: 'The Pa300 cannot be read, and nothing can be backed up over MIDI. The editor chooses styles, their elements, Single Touch Settings and SongBook entries. It sets the sounds and the mix of the 16 channels, the four effects with all their settings, and the tuning. MIDI messages do not reach styles, performances, sounds and songs as data. Checked with the unit\'s own program in an emulator, not on hardware.',
});
