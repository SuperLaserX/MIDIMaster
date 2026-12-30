// Kurzweil MicroPiano (1993): its program, effect and levels, from the owner's manual. docs/devices/kurzweil-pc88.md
import { page, unitDef } from './kurzweil-live-common.js';
import { list } from './live-rows.js';

export const PROGRAMS = 'Classical Piano, solo tuning|Stage Piano, solo tuning|Classical Piano, ensemble tuning|Stage Piano, ensemble tuning|Bright Piano|Sustain Piano|Stage Piano & Strings|Piano & String Pad|Tack Piano|Bright Electric Grand|Tight Electric Grand|Warm Electric Grand|Digital Electric Grand|Classic Electric Piano|Digital Electric Piano|Dyno-Electric Piano|Hard Dyno-Electric Piano|Stereo Hard Electric Piano|Stereo Tremolo Digital Electric Piano|Digital Electric Piano & String Pad|Rock Organ 1|Rock Organ 2|Percussion Organ|Ballad Organ 1|Ballad Organ 2|Organ & Piano|Fast Strings 1|Fast Strings 2|Touch Strings|Stereo Slow Strings|Stereo Slow String Pad|Slow Digital Pad'.split('|');
const EFFECTS = list('No Effect', 'Room', 'Bright Room', 'Stage', 'Bright Stage', 'Hall', 'Bright Hall', 'Large Hall', 'Large Bright Hall', 'Chorus', 'Room + Chorus', 'Bright Room + Chorus', 'Stage + Chorus', 'Bright Stage + Chorus', 'Hall + Chorus', 'Bright Hall + Chorus', 'Deep Space', 'as the program');
const isWet = (r) => /^(reverb|chorus)$/.test(r.key), wet = { def: 32, help: '0 dry, 127 wet. A new effect puts its own level back' };
export default unitDef({
  name: 'MicroPiano', inOnly: true, coverage: 'The program, the effect and the levels of the MicroPiano. It has a MIDI IN only and stores nothing. Built from its owner\'s manual, not checked with the unit\'s own program or on hardware.',
  objects: [page({ key: 'sound', page: 'Sound', icon: '◆', label: 'Sound', unit: 'the MicroPiano', note: 'It forgets all of this when you switch it off: "Send to the MicroPiano" sets it again.', rows: [
    // program change 0 and 1 both choose program 1
    { key: 'program', group: 'Program', label: 'Program', pc: true, options: PROGRAMS.map((t, i) => [i + 1, `${i + 1} ${t}`]), resets: isWet }, { key: 'volume', group: 'Program', label: 'Volume', cc: 7, def: 100 }, { key: 'wheel', group: 'Program', label: 'Modulation', cc: 1, def: 0, help: 'Acts in some programs' },
    { key: 'effect', group: 'Effects', label: 'Effect', cc: 83, ...EFFECTS, near: (v) => Math.min(17, v), resets: isWet }, { key: 'reverb', group: 'Effects', label: 'Reverb', cc: 91, ...wet }, { key: 'chorus', group: 'Effects', label: 'Chorus', cc: 93, ...wet },
  ] })],
  setup: [{ name: 'Channel', value: 'the channel on this page (new unit: 1)', where: 'Channel button', need: 'everything.', required: true }, { name: 'Program Change/Enable', value: 'ON', where: 'configuration mode: hold Tuning at power on, press Program', need: 'choosing programs.', required: true }],
  midiNotes: ['Transpose, tuning, link mode and the velocity curve are on the panel only.'],
});
