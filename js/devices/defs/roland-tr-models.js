// The Roland TR units the TR-8S modules serve: the TR-8S and the TR-6S. Both take the same SysEx (model ID 00 00 00
// 45), the same parameter map and the same block commands (Roland's TR Editor 2.00 drives both with one script, and the
// TR-6S's own factory memory has the TR-8S's layout: docs/devices/roland-tr-6s.md). What differs is here: the names, the
// instruments (the TR-6S has six, in the first six of the eleven places), the jacks and the texts. The modules are
// written for a model: makeParams (roland-tr-8s-params.js), makePattern, makeTranslators, makeEditor (roland-tr-8s.js),
// and an io object carries its model for the shared transfers (roland-tr-8s-samples.js makeIo).

/** The eleven instrument places of a kit and a pattern, as the parameter map names them. */
export const SLOTS = ['BD', 'SD', 'LT', 'MT', 'HT', 'RS', 'HC', 'CH', 'OH', 'CC', 'RC'];

const newMemory = () => ({ slots: null, unit: null, summary: null, at: 0 });

export const TR8S = {
  id: 'roland-tr-8s', name: 'TR-8S', checked: true,
  // the USB MIDI ports: "TR-8S CTRL" answers SysEx, "TR-8S" is the plain port
  port: /TR-8S/i, ctrl: /TR-8S CTRL/i, identity: { family: [0x45, 0x03] },
  instruments: SLOTS, trigger: true, extIn: true, outputs: true,
  notes: [36, 38, 43, 47, 50, 37, 39, 42, 46, 49, 51],
  // the instruments a sample of a category goes on (roland-tr-8s-samples.js assignPlan)
  prefer: { 1: [0], 2: [1], 3: [2, 3, 4], 4: [5], 5: [6], 6: [7, 8], 7: [9, 10] },
  lend: 10, // the instrument "Play on the unit" borrows (RC)
  planKey: 'midimaster.tr8s.cardImport',
  tones: { user: null }, memory: newMemory(),
  coverage: 'Edits kits (11 instruments, tones, effects), patterns (steps and settings; motion shown as lanes), the system and the Mixer. Samples: the 400 user slots over USB (list, play, edit, import, export, delete). Checked on hardware.',
  texts: {
    hiddenGroup: 'Not on the OS 3.00 screens',
    hidden: 'Not on the TR-8S\'s OS 3.00 UTILITY screens (checked on the unit\'s screens); named as the maker\'s parameter script names it, kept as read.',
    hiddenNote: 'Settings no OS 3.00 screen shows: kept as the unit has them.',
    notShown: 'Not on the unit\'s OS 3.00 screens (Reference manual); named as the maker\'s parameter script names it. Typed as the stored number.',
    saveSystem: 'Changes are lost at power off until saved on the TR-8S: [WRITE], [VALUE] to System, [ENTER], OK, [ENTER]. No MIDI message saves the system settings (with UTILITY Auto Save ON the unit saves them when turned off). The category names (USER01-32, edited on the Samples page) are saved the same way. Reference manual p. 18.',
    saveNames: 'Lost at power off until saved on the TR-8S: [WRITE], [VALUE] to System, [ENTER], OK, [ENTER] (no MIDI message saves them).',
    optimize: 'A sample needs one run. On the TR-8S, UTILITY > SAMPLE:Optimize joins them (its screen shows Free and Fragment): back up first; it may take tens of minutes; never switch off meanwhile (Reference manual p. 44).',
    cardLimit: ' The TR-8S\'s folder list stops at folder 389 (seen on the unit): keep fewer folders in SAMPLE.',
    storage: ' in storage mode (hold SHIFT while connecting USB; MIDI stops meanwhile)',
    startNote: 'The unit takes a DT1 here but answers every read on TR-8S CTRL (checked).',
  },
};

export const TR6S = {
  id: 'roland-tr-6s', name: 'TR-6S', checked: false,
  port: /TR-6S/i, ctrl: /TR-6S CTRL/i, identity: null,
  instruments: ['BD', 'SD', 'LT', 'HC', 'CH', 'OH'], trigger: false, extIn: false, outputs: false,
  notes: [36, 38, 43, 39, 42, 46],
  prefer: { 1: [0], 2: [1], 3: [2], 5: [3], 6: [4, 5] },
  lend: 5, // OH
  planKey: 'midimaster.tr6s.cardImport',
  tones: { user: null }, memory: newMemory(),
  // the system values of its factory memory that differ from the TR-8S's defaults (the simulator's)
  system: { 'Pattern Ch': 9, 'Kit Ch': 0, notes: [36, 38, 43, 39, 42, 46, 128, 128, 128, 128, 128, 35, 40, 41, 54, 44, 55, 128, 128, 128, 128, 128] },
  coverage: 'Edits kits (6 instruments, tones, effects), patterns (steps, settings, motion lanes), the system, the Mixer and the 400 user samples over USB. Built from Roland\'s editor app and the factory memory; the program is encrypted. Not tested on hardware.',
  texts: {
    hiddenGroup: 'Not in the UTILITY menu',
    hidden: 'Not in the UTILITY menu that Roland publishes for the TR-6S; named as the maker\'s parameter script names it, kept as read.',
    hiddenNote: 'Settings the published UTILITY menu does not list: kept as the unit has them.',
    notShown: 'Not in the published menus of the unit; named as the maker\'s parameter script names it. Typed as the stored number.',
    saveSystem: 'Changes are lost at power off until you save them on the TR-6S: hold [SHIFT], press [EXIT], turn [VALUE] to System, press it, OK. No MIDI message saves the system settings (with UTILITY Auto Save ON the unit saves them when turned off). Save the category names (USER01-32, on the Samples page) the same way.',
    saveNames: 'Lost at power off until you save them on the TR-6S: hold [SHIFT], press [EXIT], turn [VALUE] to System, press it, OK (no MIDI message saves them).',
    optimize: 'A sample needs one run. On the TR-6S, UTILITY, SAMPLE:Optimize joins them (its screen shows Free and Fragment). Make a backup first. It can take tens of minutes: do not switch off meanwhile.',
    cardLimit: ' On the TR-6S a folder takes at most 256 files.',
    storage: ' in storage mode (connect USB while it is off, then hold [SAMPLE] at power on; MIDI stops meanwhile)',
    startNote: 'Reads are answered on TR-6S CTRL.',
  },
};

export const TR_MODELS = [TR8S, TR6S];
/** The place (0-10) of an instrument in the map is its index in `instruments`; the map's own field name of that place. */
export const slotName = (i) => SLOTS[i];
/** The model an io object serves (its error texts, its instruments): the TR-8S unless makeIo was given another. */
export const modelOf = (io) => io?.model ?? TR8S;
