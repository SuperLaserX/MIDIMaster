// Kurzweil ME-1, the Micro Ensemble (2002): programs and controllers of its 16 channels and its effects, from the Reference Guide and the addendum for
// software 1.2. Its two banks are banks 0 and 6 of the PC2 (page 11 of the guide). docs/devices/kurzweil-pc88.md
import { page, channels, unitDef } from './kurzweil-live-common.js';
import { list, range } from './live-rows.js';
import { PROGRAMS } from './kurzweil-pc2-names.js';

/** As the panel counts them: bank letter A to P, program 1 to 16. The guide's page 9 against page 11. */
export const PANEL = range(256).map((i) => { const b = i >> 4, n = i & 15; return { panel: `${'ABCDEFGHIJKLMNOP'[b]}${n + 1}`, midi: n < 8 ? b * 8 + n : 6 * 128 + b * 8 + n - 8 }; });
export const VOICES = PANEL.map((x) => [x.midi, `${x.panel} ${PROGRAMS[x.midi + 1]}`]);
const EFFECTS = list('None', 'Room & Chorus', 'Bright Room & Chorus', 'Stage & Chorus', 'Bright Stage & Chorus', 'Hall & Chorus', 'Bright Hall & Chorus', 'Large Hall & Chorus', 'Large Bright Hall & Chorus', 'Deep Space');
const wet = { def: 32, help: '0 dry, 127 wet' };
export default unitDef({
  name: 'ME-1', inOnly: true, coverage: 'The programs and controllers of the 16 channels and the effects of the ME-1. It has a MIDI IN only and keeps nothing without power. Built from its Reference Guide, not checked with the unit\'s own program or on hardware.',
  objects: [channels({ unit: 'the ME-1', voices: VOICES, more: [['wheel', 'Modulation', 1, { def: 0 }]], note: 'The ME-1 forgets all of this when you switch it off: "Send to the ME-1" sets it again.' }),
    page({ key: 'unit', page: 'Effects', icon: '◆', label: 'Effects', unit: 'the ME-1', note: 'One effect for all channels.', rows: [{ key: 'type', group: 'Effects', label: 'Effect', cc: 90, ...EFFECTS, resets: () => true }, { key: 'reverb', group: 'Effects', label: 'Reverb', cc: 91, ...wet }, { key: 'chorus', group: 'Effects', label: 'Chorus', cc: 93, ...wet }] })],
  setup: [{ name: 'MIDI channels', value: 'ON (their LED does not blink)', where: 'Channel Mode, software 1.2', need: 'the channels you use.' }],
  midiNotes: ['Transpose, tuning and the demo songs are on the panel only.', 'It answers no message that the guide names.'],
});
