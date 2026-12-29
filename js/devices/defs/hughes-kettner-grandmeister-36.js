// Hughes & Kettner GrandMeister 36: the knobs and switches of the preset that plays, by controllers. No document tells how the amp gives its
// settings back, so it cannot be read here. See docs/devices/hughes-kettner-grandmeister-36.md.

import { openTable, fx, sw } from './cc-unknown.js';
import { ampTranslator } from './cc-amp-translate.js';
import { steps } from './cc-live.js';

const ID = 'hughes-kettner-grandmeister-36', MS = (v) => Math.round(51 + (v * 1309) / 127);
export const ROWS = [
  fx('channel', 'amp', 'Channel', 'Channel', 31, { ...steps([0, 'Clean'], [32, 'Crunch'], [64, 'Lead'], [96, 'Ultra']), def: 0 }), sw('boost', 'amp', 'Channel', 'Boost', 64, { def: 0 }),
  fx('gain', 'amp', 'Channel', 'Gain', 56, { def: 64 }), fx('bass', 'amp', 'Channel', 'Bass', 21, { def: 64 }), fx('mid', 'amp', 'Channel', 'Mid', 22, { def: 64 }), fx('treble', 'amp', 'Channel', 'Treble', 23, { def: 64 }), fx('volume', 'amp', 'Channel', 'Volume', 57, { def: 64, generator: false, help: 'The level of the preset. The middle is a good start' }),
  fx('resonance', 'amp', 'Power amp', 'Resonance', 24, { def: 64 }), fx('presence', 'amp', 'Power amp', 'Presence', 25, { def: 64 }),
  fx('soak', 'amp', 'Power amp', 'Power soak', 30, { ...steps([0, 'Speaker off'], [26, '1 watt'], [52, '5 watts'], [78, '18 watts'], [102, '36 watts']), def: null, generator: false }),
  sw('gate', 'amp', 'Switches', 'Noise gate', 63, { def: 0 }), sw('loop', 'amp', 'Switches', 'FX loop', 55, { def: 0 }), sw('mute', 'amp', 'Switches', 'Mute', 9, { def: null, generator: false, help: 'Stays on until the channel or the volume changes, or the amp starts again' }),
  sw('rev.on', 'fx', 'Reverb', 'Reverb on', 54, { def: 0 }), fx('rev.level', 'fx', 'Reverb', 'Volume', 29, { def: 40, help: 'More volume is also a longer reverb' }),
  sw('dly.on', 'fx', 'Delay', 'Delay on', 53, { def: 0 }), fx('dly.time', 'fx', 'Delay', 'Time', 4, { def: 34, format: (v) => `${MS(v)} ms`, parse: (t) => { const m = /(\d+(?:[.,]\d+)?)/.exec(t); return m ? Math.max(0, Math.min(127, Math.round(((Number(m[1].replace(',', '.')) - 51) * 127) / 1309))) : null; }, help: 'About: 51 to 1360 ms in 128 steps' }), fx('dly.fb', 'fx', 'Delay', 'Feedback', 27, { def: 40 }), fx('dly.level', 'fx', 'Delay', 'Volume', 28, { def: 50 }),
  sw('mod.on', 'fx', 'Modulation', 'Modulation on', 52, { def: 0 }), fx('mod.type', 'fx', 'Modulation', 'Type', 12, { ...steps([0, 'Chorus'], [32, 'Flanger'], [64, 'Phaser'], [96, 'Tremolo']), def: 0, help: 'Each type has a quarter of the range' }), fx('mod.speed', 'fx', 'Modulation', 'Speed', 26, { def: 40, help: 'Of the type that plays, in 64 steps' }), fx('mod.depth', 'fx', 'Modulation', 'Intensity', 1, { def: 50 }),
];
const MAP = { drive: 'gain', level: 'volume', amp: { key: 'channel' }, tone: { bass: 'bass', treble: 'treble' }, effects: { reverb: { on: 'rev.on', level: 'rev.level' }, delay: { on: 'dly.on', feedback: 'dly.fb', level: 'dly.level' }, modulation: { on: 'mod.on', rate: 'mod.speed', depth: 'mod.depth', type: { key: 'mod.type', words: [[32, /flang/i], [64, /phas|vibe/i], [96, /trem|pan/i], [0, /./]] } } } };
const table = openTable(ROWS), MIDISET = 'Switch to STANDBY, then hold Noise Gate and FX-Loop for 3 seconds';

export default {
  coverage: 'Every function that the amp takes by controller, live, and its 128 presets by Program Change. Built from the maker\'s controller lists (the manuals of the amp and of its foot board) and the maker\'s chart of the switching ranges. The amp cannot be read: a setting is unknown ("?") until it is set. Presets are stored on the amp. Not checked with the amp\'s own program or on hardware.',
  fromDocs: true, deviceId: false, identity: false,
  unitSetup: [{ name: 'MIDI channel', value: 'the channel on this page, or Omni On', where: MIDISET, need: 'everything.', required: true }],
  recognise: () => false, isOwn: () => false, requests: [], simulate: () => table.simulate(),
  objects: [table.page({ key: 'preset', page: 'Preset', icon: '◆', label: 'Preset', unit: 'GrandMeister', follows: false, sections: [{ key: 'amp', label: 'Amp' }, { key: 'fx', label: 'Effects' }],
    note: 'An effect must be in the preset before its switch works. To store: hold Store on the amp for 2 seconds.', choose: { count: 128, word: 'preset' }, ...ampTranslator({ id: ID, label: 'GrandMeister 36', table, map: MAP }) })],
  midiNotes: ['Program Change 0-127 selects presets 1-128.', 'Gain and volume have two controllers each: the editor sends the direct ones (56, 57), not the soft ones for pedals (20, 7).'],
  _test: { table, MS },
};
