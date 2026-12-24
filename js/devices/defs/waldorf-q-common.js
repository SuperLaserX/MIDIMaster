// Waldorf Q and Q+ (keyboard and rack), OS 3.02 and 3.54: sounds, multis, drum maps, step sequencer patterns and settings. One design:
// the two systems differ in a few settings and names only. The editor: waldorf-q-family.js; messages and data: waldorf-q-codec.js;
// parameters: -params.js; patterns: -pattern.js; docs/devices/waldorf-q.md.

import { qFamily } from './waldorf-q-family.js';
import { codec, FILTER_TYPES } from './waldorf-q-codec.js';
import * as params from './waldorf-q-params.js';
import * as translate from './waldorf-q-translate.js';
import { patterns } from './waldorf-q-pattern.js';
import { simulate } from './waldorf-q-sim.js';

const PLUS = 3.5; // the Q+ has the systems from here up

export function qEditor(plus) {
  const X = codec(plus);
  const P = { ...params, SOUND_PARAMS: params.soundParams(plus), GLOBAL_PARAMS: params.globalParams(plus) };
  return qFamily({
    X, P, translate, simulate: () => simulate(X, plus), name: plus ? 'Q+' : 'Q', deviceIds: ['waldorf-q', 'waldorf-qplus'], namesFrom: ['pattern'], extra: patterns({ X, P }),
    coverage: 'Edits every sound, multi, drum map, step sequencer pattern and setting. Reads and stores the 300 sounds, 100 multis, 20 drum maps and 100 patterns, and those on a memory card. Checked with its own OS in an emulator, not on hardware.',
    identity: (raw) => { const id = X.identity(raw); return !!id && (parseFloat(id.version) >= PLUS) === plus; },
    tidy: 'The unit remembers the changes of each sound: opened again, it has them.',
    sharing: 'Instruments with the same sound share its changes.',
    multiNote: 'Instruments 1-4 have the effects of their sounds; Output FX1-4 sends another instrument through them.',
    effectAlone: () => true,
    itsOwn: plus ? { [X.ID.sound]: FILTER_TYPES } : {}, // Auto Analog on SysEx: the unit gives a sound that comes in its analog filters
    status: 'Rx.Stat.', playing: (status) => (status & 3) > 0,
    storeGap: 100,
    // about a hundred changes without a pause, and the unit falls behind for seconds and loses some; 5 ms are enough
    changeGap: 8,
    keepsMode: true,
    // the unit keeps a changed copy of every sound place, and gives that when the place is read: data sent to the edit buffer would
    // change the copy of the place chosen now, so a sound is opened by its number
    alwaysPick: true,
    // a change of an instrument's sound loads it only for the instrument chosen on the unit
    wholeMulti: true,
  });
}
