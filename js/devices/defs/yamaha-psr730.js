// Yamaha PSR-730, from its own program (docs/devices/yamaha-psr730.md). The PSR-630 has the same program with fewer voices and styles.
import * as data from './yamaha-psr730-data.js';
import * as fxData from './yamaha-psr730-fx-data.js';
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

const range = (n, at) => Array.from({ length: n }, (_, i) => at + i);
const OWN = 0x73, STYLE = 0x7e, SECTIONS = 0x28, KNOWN = (b) => (b[0] === 0x11 ? b.length === 4 && b[1] < 16 && b[2] === 0x45 : b.length === 1 && [2, 3, 0x13, 0x14].includes(b[0]));
/** The program has a test mode behind messages of its own family, so only those that it was seen to follow may go out. */
function ownFault(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x43) return null;
  if (raw[2] === STYLE) return (raw[3] === 0 && raw.length === 7 && raw[4] < SECTIONS) || (raw[3] === 1 && raw.length === 9) ? null : 'a message the unit does not know';
  if ((raw[2] & 0xf0) === 0x10 && raw[3] === 0x47) return 'a message that writes to the sound chip directly';
  return raw[2] !== OWN || (raw[3] === 1 && KNOWN(Array.from(raw.slice(4, -1)))) ? null : 'a message the unit does not know';
}
const def = arrangerDevice({
  id: 'yamaha-psr730', name: 'PSR-730', data, mask: 1, fxData, fx: '730', insertions: 2, wideInsertions: true, controllers: 3, ownNames: true, partEq: false, offsets: false, mic: false, harmony: false, depths: [],
  omit: [...range(17, 0x30), ...range(20, 0x53), ...range(6, 0x69)], starts: { reverb: [1, 0], chorus: [65, 0], variation: [5, 0], insertion: [0, 0] },
  noInst: true, chords: false, sectionsAB: true, docPlay: true, volumeMode: true,
  unitSetup: [{ name: 'HOST SELECT switch', value: 'MIDI', when: 'with MIDI cables', need: 'the MIDI connectors to work.', required: true }],
});
const never = def.neverSend, skip = def.skipOnSend;
const note = 'Live over MIDI. The unit follows Master Volume and Transpose, but it always reports them as 127 and 0.';
export default {
  ...def, fromDocs: undefined, objects: def.objects.map((o) => (o.key === 'system' ? { ...o, note } : o)),
  coverage: 'Edits the PSR-730\'s sound engine live: system, reverb, chorus, variation, two insertion effects, master EQ, the 16 parts and the two drum setups. The page Panel has the style sections, the tempo and the clock. Songs, registrations, custom styles and disks have no messages.',
  neverSend: (raw) => never(raw) ?? ownFault(raw),
  skipOnSend: (raw) => skip(raw) ?? ownFault(raw),
};
