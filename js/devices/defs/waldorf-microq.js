// Waldorf Micro Q (rack and keyboard), OS 2.23: sounds, multis, drum maps and settings. The editor: waldorf-q-family.js; messages and
// data: waldorf-microq-codec.js; parameters: -params.js; docs/devices/waldorf-microq.md.

import { qFamily } from './waldorf-q-family.js';
import * as X from './waldorf-microq-codec.js';
import * as P from './waldorf-microq-params.js';
import * as translate from './waldorf-microq-translate.js';
import { simulate } from './waldorf-microq-sim.js';

const text = (at) => (d) => String.fromCharCode(...d.slice(at, at + 16)).trim();
export const soundName = text(X.AT.name);
export const multiName = text(16);
export const drumName = text(368);

export default qFamily({
  X, P, translate, simulate: () => simulate(), name: 'Micro Q',
  coverage: 'Edits every sound, multi, drum map and setting. Reads and stores the 300 sounds, 100 multis and 20 drum maps, and those on a memory card. Checked with its own OS in an emulator, not on hardware.',
  identity: (raw) => !!X.identity(raw),
  tidy: 'After about 280 stores the unit tidies its memory ("Reorganizing Memory"): that store takes 15 seconds.',
  sharing: 'Selecting a sound loads the stored sounds of all instruments again.',
  multiNote: 'Instruments 1-4 use the effects of their sounds, 5-16 share effect 2 (Global page).',
  // effect 1 of instruments 1-4, effect 2 of the linked instrument
  effectAlone: (i, p, link) => (p < 144 ? i < 4 : i === link - 1),
  // a multi's Status on the rack, an effect type it does not have
  itsOwn: { [X.ID.sound]: [128, 144], [X.ID.multi]: Array.from({ length: X.INSTRUMENTS }, (_, i) => X.instAt(i) + 7), [X.ID.drum]: [X.DRUM_FX, X.DRUM_FX + 16] },
  status: 'Status', playing: (status) => status > 0,
  storeGap: 60,
});
