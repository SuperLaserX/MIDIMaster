// TC-Helicon VoiceTone Correct XT (OS 1.2.01), a pedal for tone and pitch correction without presets; see docs/devices/tchelicon-voicetone-correct-xt.md.
// Shared with the VoiceTone Harmony-G XT and Synth: tchelicon-voicetone-small.js. Messages: tchelicon-vl2-common.js. Editor: tchelicon-vl2-editor.js.
import { makeUnit } from './tchelicon-vl2-common.js';
import { makeEditor } from './tchelicon-vl2-editor.js';
import { ONOFF, list, makeSmallControls, micButton, usbSetup } from './tchelicon-voicetone-small.js';

/** A row: number for SysEx, lowest, highest, new value, -, name. The rows without a name do nothing in the program. */
export const SETUP = [[1, 0, 1, 1, '#raw', 'tone'], [2, 0, 1, 0, '#raw', 'pitch'], [3, 0, 1, 1, '#raw', 'display'], [4, 0, 1, 1, '#raw', 'comp'], [5, 0, 1, 0, '#raw', 'phantom'], [6, 0, 16, 1, '#raw'], [7, 0, 1, 1, '#raw'], [8, 0, 3, 0, '#raw'], [9, 0, 127, 0, '#raw'], [10, 0, 8, 4, '#raw', 'mic'],
  [21, 0, 1, 0, '#raw', 'warmth'], [22, 0, 1, 1, '#raw', 'shape'], [53, 0, 1, 1, '#raw', 'gate'], [68, 0, 1, 1, '#raw', 'feedback'], [69, 0, 1, 0, '#raw', 'manual']];
/** Two numbers that the setup does not hold. RESET: the unit clears its feedback filters at every message. FIND: it looks for feedback while this is 1. */
export const RESET = 67, FIND = 70;

export const unit = makeUnit({ name: 'VoiceTone Correct XT', model: 0x64, PRESET: [], SETUP, TEXTS: [], presets: 0, steps: 1, packets: 1, version: 90, ids: { own: 'own', now: 'now' }, plain: true, demo: { presets: [['None', {}]] } });
const controls = makeSmallControls(unit, {
  build({ setup }) {
    const sw = (role, label, group, help) => setup(role, label, group, { options: ONOFF, help });
    sw('tone', 'Tone', 'Tone', 'The Tone footswitch: all of the tone section'); sw('shape', 'Adaptive shape', 'Tone', 'Equalizer that follows the voice. The Shape knob sets its amount'); sw('comp', 'Adaptive compression', 'Tone', 'Compressor and de-esser. The Dynamics knob sets the amount'); sw('warmth', 'Warmth', 'Tone', 'A fuller low range'); sw('gate', 'Gate', 'Tone', 'Closes the microphone when nobody sings');
    sw('pitch', 'Pitch correction', 'Pitch', 'The Pitch footswitch. The Pitch knob sets the amount'); sw('display', 'Pitch display', 'Pitch', 'The lamps that show the sung note');
    sw('feedback', 'Anti-feedback', 'Feedback', 'Filters that turn down a tone that howls'); sw('manual', 'Manual anti-feedback', 'Feedback', 'The filters stay where they are until you look for feedback again');
    sw('phantom', 'Phantom power', 'Input', 'For condenser microphones, and for the button of a TC-Helicon microphone'); setup('mic', 'Microphone button', 'Input', { control: 'list', options: list(micButton('Tone on or off', 'Pitch correction on or off')), help: 'Needs phantom power' });
  },
  layout: [], setupLayout: [{ group: 'Tone' }, { group: 'Pitch' }, { group: 'Feedback' }, { group: 'Input' }], toEffects: () => ({}), fromEffects: () => [],
});
const made = makeEditor(unit, {
  controls, usb: true, minutes: 1, setupNote: 'Some are lost at power off: Send keeps them all. The three knobs work only on the unit.', unitSetup: [usbSetup],
  midiNotes: [
    'SysEx F0 00 01 38 00 64 <command> <data> F7. The device ID is always 0: the unit takes no other, not even 7F. Numbers have seven bits in a byte, the high ones first: a number two bytes, a value four.',
    'Request: 15 00. The unit answers with its setup in one message 13. It has no presets: request 45 gives 34 02.', 'Command 22 sets one value at once. There is no answer. Values 1, 3, 4, 22, 53 and 68 are kept at power off; 2, 5, 10, 21 and 69 are kept only after a whole setup (13).',
    'After a whole setup the unit answers 34 01. 34 05: damaged on the way.', `Value ${RESET} clears the feedback filters. Value ${FIND} with 1 makes the unit look for feedback, 0 ends it.`, 'The unit takes no program change and no controllers. The editor does not send 54 and 7E (service and tests).',
  ],
  coverage: 'Edits all switches of the unit: tone, pitch correction, anti-feedback, input. A change plays at once. The unit has no presets, and its three knobs cannot be read or set. OS 1.2.01. Checked with the unit\'s own program in an emulator, not on hardware.',
});
export const { M } = made;
const say = (api, n, v) => api.send(unit.valueMessage(0, n, v)), on = (api, r) => { const d = api.g?.objectData?.setup; return !!d && unit.setupVal(d, unit.atSetup(r)) === 1; };
export const resetFilters = {
  label: 'Reset filters', title: 'Clear the anti-feedback filters',
  run: async (api) => { if (!(await api.confirm('Reset filters', 'Clear all anti-feedback filters? The feedback can come back: turn the loudspeakers down first.', 'Reset'))) return false; say(api, RESET, 1); say(api, RESET, 0); api.toast('The filters are clear.', 'good'); return true; },
};
/** As holding both footswitches. seconds: how long the unit looks. */
export const findFeedback = {
  label: 'Find feedback', title: 'Look for feedback for 3 seconds and set the filters. Manual anti-feedback must be on', wait: 3000,
  run: async (api) => {
    if (!on(api, 'manual')) { api.toast('Switch Manual anti-feedback on first.', 'warn'); return false; }
    if (!(await api.confirm('Find feedback', 'The unit looks for feedback for 3 seconds and sets its filters. The loudspeakers can howl.', 'Start'))) return false;
    say(api, FIND, 1); try { await new Promise((r) => { setTimeout(r, findFeedback.wait); }); } finally { say(api, FIND, 0); } api.toast('The search is over.', 'good'); return true;
  },
};
M.setupObject.actions.push(resetFilters, findFeedback); M.setupObject.namesFrom = [];
export const def = { ...made.def, objects: [M.setupObject] };
export default def;
