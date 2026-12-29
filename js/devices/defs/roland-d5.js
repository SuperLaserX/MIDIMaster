// Roland D-5, from the MIDI implementation in its owner's manual (docs/devices/roland-d5.md): the D-10's sounds without reverb, rhythm
// patterns and rhythm track, and with a patch effect (chord play, harmony, chase, arpeggio). The editor is d10Family (roland-d10.js).
//   03 04 40  the effect of the patch that plays (6 bytes)      0D 00 00  the effects of the stored patches, 128 x 6
import { d10Family, D10_AT } from './roland-d10.js';

const at = (img, from, n) => [...img.keys()].some((a) => a >= from && a < from + n);

const def = d10Family({
  id: 'roland-d5', model: 'D-5', reverb: false, statesSend: true,
  // its own addresses: the patch effects; a D-10's or D-20's dump has rhythm patterns or a track
  prefer: (img) => (at(img, D10_AT.effects, 128 * 6) || at(img, D10_AT.effect, 6) ? 1.7 : 0.6),
  unitSetup: [
    { name: 'MIDI Exclu Unit#', value: '17', where: 'MIDI, then DISPLAY until Exclu Unit# shows', need: 'everything this editor reads and sends.', required: true, more: '17 is device ID 10 (hex), and what the D-5 has after switching on. For another number set the device ID on this page to it.' },
    { name: 'Play mode', value: 'Performance, for patches', where: 'leave ROM Play and Manual Drums', need: 'changes to the patch that plays.', more: 'Parts and timbres need the Multi Timbral mode. The D-5 takes each only in its own mode.' },
  ],
  readHint: () => 'Leave ROM Play on the D-5 and check that its Exclu Unit# is 17.',
  systemNote: 'MIDI channels, memory protect and the MIDI switches are only on the unit.',
  coverage: 'Edits the D-5\'s tones, timbres, patches with their patch effect, parts, rhythm setup and tuning. Reads and writes the internal memory. Not covered: a memory card and the MIDI settings (panel only). Built from the owner\'s manual and not checked on a unit.',
});
def.fromDocs = true;
export default def;
