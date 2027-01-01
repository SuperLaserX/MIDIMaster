// Yamaha PSR-530 (1997) on the shared code of Yamaha's arranger keyboards (yamaha-xg-arranger-device.js), from its program and its owner's manual
// (docs/devices/yamaha-psr530.md): XG with 16 parts, reverb, chorus and one DSP, two drum setups; style sections, tempo and clock over its own messages.
import * as data from './yamaha-psr530-data.js';
import * as fxData from './yamaha-psr530-fx-data.js';
import { arrangerDevice } from './yamaha-xg-arranger-device.js';

const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i), sum = (a) => a.reduce((s, x) => s + x, 0) & 127;
const OWN = 0x73, STYLE = 0x7e;
/** The unit's bulk dumps, F0 43 73 4B 06 kind + length + data + checksum F7, one nibble a byte; `head`: how many bytes the length has. */
export const DUMPS = { 9: { name: 'Registrations', head: 4 }, 10: { name: 'User songs', head: 6 }, 8: { name: 'User pads', head: 4 }, 7: { name: 'User styles', head: 6 } };
const START = 6, REGISTRATIONS = { head: 128, count: 32, size: 1057 };
const isDump = (raw) => raw?.length > 16 && raw[0] === 0xf0 && raw[1] === 0x43 && raw[2] === OWN && raw[3] === 0x4b && raw[4] === 6 && !!DUMPS[raw[5]];
/** null, or what is wrong with a dump: the unit does not check all of it, and clears its memory after an error. */
export function dumpFault(raw) {
  const kind = DUMPS[raw[5]], at = START + kind.head, b = Array.from(raw), body = b.slice(at, -1);
  if (b.at(-1) !== 0xf7 || body.some((x) => x > 127)) return 'a damaged dump';
  if (raw[5] === 9) {
    const { head, count, size } = REGISTRATIONS, one = (k) => body.slice(head + k * size, head + (k + 1) * size);
    return body.length === head + count * size + 1 && range(count).every((k) => sum(one(k)) === 0) ? null : 'a damaged dump';
  }
  if (sum(body)) return 'a damaged dump';
  return raw[5] === 10 && body.every((x) => !x) ? 'an empty user song, which the unit takes as an error' : null;
}

const SECTIONS = 0x28, KNOWN = (b) => (b[0] === 0x11 ? b.length === 4 && b[1] < 16 && b[2] === 0x45 : b.length === 1 && [2, 3, 0x13, 0x14].includes(b[0]));
/** The unit's program has a test mode and a fault behind messages of its own family, so only the known ones may go out. */
function ownFault(raw) {
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x43) return null;
  if (raw[2] === STYLE) return (raw[3] === 0 && raw.length === 7 && raw[4] < SECTIONS) || (raw[3] === 1 && raw.length === 9) ? null : 'a message the unit does not know';
  if ((raw[2] & 0xf0) === 0x10 && raw[3] === 0x47) return 'a message that writes to the sound chip directly';
  if (raw[2] !== OWN) return null;
  if (isDump(raw)) return dumpFault(raw);
  return raw[3] === 1 && KNOWN(Array.from(raw.slice(4, -1))) ? null : 'a message that can stop the unit';
}

const def = arrangerDevice({
  id: 'yamaha-psr530', name: 'PSR-530', data, mask: 1, fxData, fx: '530', insertions: 0, controllers: 3, ownNames: true, eq: false, partEq: false, offsets: false, mic: false, harmony: false, depths: [],
  omit: [...range(17, 0x30), ...range(20, 0x53), ...range(6, 0x69)], starts: { reverb: [1, 0], chorus: [65, 0], variation: [5, 0] },
  noInst: true, chords: false, sectionsAB: true, docPlay: true, volumeMode: true, isDump, dumpLabel: 'Registrations, songs, pads and styles (bulk dump)',
  unitSetup: [
    { name: 'HOST SELECT switch', value: 'MIDI', when: 'with MIDI cables', need: 'the MIDI connectors to work.', required: true },
    { name: 'Rcv.Mod', value: 'nor', where: 'MENU: MIDI, SUB MENU: Rcv.Mod, for each channel', need: 'the 16 parts to play on their MIDI channels.' },
  ],
});
const never = def.neverSend, skip = def.skipOnSend;
export default {
  ...def, fromDocs: undefined,
  coverage: 'Edits the PSR-530\'s sound engine live: system, reverb, chorus, DSP, the 16 parts and the two drum setups. The page Panel has the style sections and the tempo. The unit does not send its registrations, songs, pads and styles on request: start BlkSnd? on the unit, and the editor keeps that dump and can send it back.',
  neverSend: (raw) => never(raw) ?? ownFault(raw),
  skipOnSend: (raw) => skip(raw) ?? ownFault(raw),
  gapAfter: (raw) => (isDump(raw) ? 300 : def.gapAfter(raw)),
};
