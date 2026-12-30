// Behringer Wasp Deluxe (2020), from the System Exclusive Commands in its quick start guide (pages 18 to 21). docs/devices/behringer-poly-d.md
// The messages are those of the Model D (behringer-model-d.js), with the additions of its program 1.0.6.
import { guideSettings, OFF_ON, CURVES, PRIORITY, NOTES, TRANSPOSE, semitones } from './behringer-guide-settings.js';

const list = (t) => t.map((s, i) => [i, s]), numbers = Array.from({ length: 16 }, (_, i) => [i, String(i + 1)]), sub = (n, key) => [[0x0a, n, 0], [key]];
const { def, _test } = guideSettings({
  name: 'Wasp Deluxe', usb: /wasp/i, head: [0x00, 0x7f], anyId: 5, // 7F reaches every unit
  rows: [
    ['MIDI', 'channel', 'Channel', 0, numbers, 'The channel it plays on, until a channel switch is moved.'], ['MIDI', 'switches', 'Channel switches', 0, list(['in use', 'ignored']), 'In use: moving a channel switch of the unit changes the channel.'],
    ['Notes', 'priority', 'Key priority', 0, PRIORITY, 'Which note plays when several are held. In a poly chain it is low.'], ['Notes', 'multi', 'Multi trigger', 0, list(['off', 'on, style of 1.0.5', 'on, style of 1.0.6']), 'A new note starts the envelopes again while another is held. The style of 1.0.5 also does it when a key is let go.'],
    ['Notes', 'transpose', 'Transpose', 12, TRANSPOSE, 'Moves the notes that come in over MIDI.'], ['Notes', 'zero', 'Note at 0 volts', 36, NOTES, 'The note that gives 0 V.'],
    ['Wheels', 'curve', 'Modulation curve', 0, CURVES, 'How the modulation wheel acts along its way.'], ['Wheels', 'bendOwn', 'Set the bend range', 0, OFF_ON, 'Off: the pitch bend range is fixed.'],
    ['Wheels', 'bend', 'Pitch bend range', 12, semitones(12), 'Used with "Set the bend range" on.', { dynamic: (d) => ({ readOnly: !d[7] }) }],
    ['Poly chain', 'chain', 'Poly chain', 0, OFF_ON, 'Several units share the notes of a chord. All of them need the same channel.'], ['Poly chain', 'place', 'Place in the chain', 0, numbers, 'The first unit plays the first note, and so on.'], ['Poly chain', 'style', 'Style', 0, list(['new', 'old']), 'How the units share the notes.'],
  ],
  messages: [sub(0x00, 'channel'), sub(0x01, 'priority'), sub(0x02, 'multi'), sub(0x03, 'bend'), sub(0x06, 'transpose'), sub(0x07, 'zero'), sub(0x08, 'chain'), sub(0x09, 'place'), sub(0x0a, 'switches'), sub(0x0b, 'curve'), sub(0x0c, 'bendOwn'), sub(0x0d, 'style')],
  blocked: { 0x0b: 'message that restores the default settings', 0x0e: 'calibration message', 0x0f: 'message that restores the calibration', 0x10: 'updater message', 0x70: 'calibration message', 0x72: 'poly chain message between units', 0x73: 'poly chain message between units', 0x7e: 'updater message' },
  notes: { 'Poly chain': 'Old: a unit without a note of its own plays the first one too. New: it is silent.' },
  unitSetup: [{ name: 'Connection', value: 'USB', where: 'USB socket', need: 'every setting: the guide sends them over USB.', more: 'The Wasp Deluxe is a class compliant USB MIDI device: it needs no driver.' }],
  midiNotes: ['Its sound is not on MIDI: set it on the panel.', 'The messages that restore the settings or the calibration are never sent.'],
});
export default def;
export { _test };
