// Behringer Poly D (2019), from the System Exclusive Data Sheet in its quick start guide (page 82). docs/devices/behringer-poly-d.md
import { guideSettings, OFF_ON, CURVES, PRIORITY, NOTES, TRANSPOSE, semitones } from './behringer-guide-settings.js';

const list = (t) => t.map((s, i) => [i, s]), range = (n) => Array.from({ length: n }, (_, i) => i), CHANNELS = range(17).map((i) => [i, i ? String(i) : 'any']), OUT = list(['off', 'MIDI OUT', 'USB', 'both']), FIXED = range(128).map((i) => [i, i ? String(i) : 'as played']);
const out = (key, label) => ['What it sends', key, label, 3, OUT, 'The sockets that these messages go to.'];
const { def, _test } = guideSettings({
  name: 'Poly D', usb: /poly ?d\b/i, head: [0x00, 0x01, 0x0c, 0x00], anyId: 7, // the last byte is the device ID; 0 reaches every unit
  rows: [
    ['MIDI', 'tx', 'Transmit channel', 0, CHANNELS, 'The channel it sends on.'], ['MIDI', 'rx', 'Receive channel', 0, CHANNELS, 'The channel it plays on.'], ['MIDI', 'id', 'Device ID', 1, range(128).map((i) => [i, i ? String(i) : 'any']), 'Tells several units apart. The editor speaks to all of them.'],
    ['Notes', 'priority', 'Key priority', 2, PRIORITY, 'Which key plays when several are held.'], ['Notes', 'multi', 'Multi trigger', 1, OFF_ON, 'A new note starts the contours again while another is held.'], ['Notes', 'transpose', 'Transpose', 12, TRANSPOSE, 'Moves the notes that come in over MIDI.'],
    ['Notes', 'zero', 'Note at 0 volts', 36, NOTES, 'The note that gives 0 V at the CV socket.'], ['Velocity', 'von', 'Note on', 0, FIXED, 'A number: always this velocity.'], ['Velocity', 'voff', 'Note off', 0, FIXED, 'A number: always this velocity.'], ['Velocity', 'vcurve', 'Curve', 0, CURVES, 'How the force on a key becomes velocity.'],
    ['Wheels', 'bend', 'Pitch bend range', 12, semitones(24), 'How far the pitch wheel goes.'], ['Wheels', 'curve', 'Modulation curve', 0, CURVES, 'How the modulation wheel acts along its way.'], ['Wheels', 'range', 'Modulation range', 2, list(['0', '1', '2 (100%)', '3', '4']), 'The guide names only step 2: 100%.'],
    ['Clock', 'source', 'Source', 0, list(['internal', 'MIDI IN', 'USB', 'trigger']), 'What the sequencer and the arpeggiator follow.'], ['Clock', 'rate', 'Sync rate', 2, list(['1 per step', '2 per quarter note', '24 per quarter note', '48 per quarter note']), 'Pulses at the sync sockets.'],
    ['Clock', 'edge', 'Sync edge', 1, list(['falling', 'rising']), 'The edge of a pulse that counts.'], ['Clock', 'clockOut', 'Sends clock to', 3, OUT, 'The sockets that the MIDI clock goes to.'],
    out('oKeys', 'Keyboard'), out('oTouch', 'Aftertouch'), out('oPitch', 'Pitch wheel'), out('oMod', 'Modulation wheel'), out('oSeq', 'Sequencer'), out('oArp', 'Arpeggiator'),
  ],
  messages: [[[0x00], ['id']], [[0x0e, 0x01], ['tx', 'rx']], [[0x0f], ['transpose']], [[0x10], ['von', 'voff', 'vcurve']], [[0x11], ['bend'], [0]], [[0x12], ['priority']], [[0x14], ['multi'], [0]], [[0x15], ['curve']], [[0x16], ['zero']], [[0x17], ['clockOut']], [[0x19], ['edge']],
    [[0x1a], ['rate']], [[0x1b], ['source']], [[0x20], ['range']], [[0x21], ['oMod']], [[0x22], ['oPitch']], [[0x23], ['oKeys']], [[0x24], ['oTouch']], [[0x25], ['oSeq']], [[0x26], ['oArp']]],
  blocked: { 0x7d: 'message that restores the factory settings' },
  unitSetup: [{ name: 'Connection', value: 'USB or MIDI IN', where: 'rear panel', need: 'every setting.', more: 'The Poly D is a class compliant USB MIDI device: it needs no driver.' }],
  midiNotes: ['Its sound is not on MIDI: set it on the panel.', 'The message that restores the factory settings is never sent.'],
});
export default def;
export { _test };
