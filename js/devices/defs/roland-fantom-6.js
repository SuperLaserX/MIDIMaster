// Roland FANTOM-6, FANTOM-7 and FANTOM-8 (2019): keyboards with ZEN-Core, V-Piano and SuperNATURAL tones in 16 zones and an
// analog filter. Addresses from Roland's MIDI Implementation 1.00; names, texts, ranges and first values from the program of
// update 3.02, which is readable. The part that answers SysEx is not: docs/devices/roland-fantom-6.md.

import { zencoreFantom } from './zencore-fantom.js';
import { PRESETS } from './zencore-presets.js';
import { ARP_STYLES, CHORD_FORMS, SNA_TONES, SNA_INSTRUMENTS } from './roland-fantom-0-data.js'; // the same lists in both programs
import { FANTOM_6, VPIANO_TONES, VPIANO_ORIGINALS } from './roland-fantom-6-data.js';

const bank = (name, msb, lsb, kind, names) => { const l = names.split('|'); return { name, msb, lsb, kind, names: l, count: l.length }; };
const user = (name, msb, count, kind) => ({ name, msb, lsb: 0, count, kind, user: true });
const BOW = ['Staccato', 'Pizzicato', 'Tremolo'];
const HORN = ['Staccato', 'Fall'];
const SAX = [...HORN, 'Subtone'];
const PIPE = ['', 'Ornament'];
const identity = [0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x5b, 0x03, 0x00, 0x00, 0x00, 0x03, 0x00, 0x00, 0xf7]; // a FANTOM-6, as printed

export const { def, _test } = zencoreFantom({
  id: 'roland-fantom-6', name: 'FANTOM', structs: FANTOM_6, identity,
  // the FANTOM-06 / 07 / 08 has the same model ID; its identity reply has 01 in place of the second 00
  describeIdentity: (raw) => (raw?.length === 15 && raw[5] === 0x41 && raw[6] === 0x5b && raw[7] === 3 && raw[8] === 0 && raw[9] === 0 ? `Roland FANTOM-${6 + raw[10]}, revision ${Array.from(raw.slice(11, 14), (b) => b.toString(16).padStart(2, '0')).join(' ')}` : null),
  ports: { input: /fantom[- ]?[678]\b/i, output: /fantom[- ]?[678]\b/i }, // the model names; the USB port's real name is not documented
  zencore: { model: [0, 0, 0, 0x5b], insts: [0, 1], waves: [8, 10, 11, 16] },
  scenes: 512, vocoder: true, big: true, vpiano: { zone: 0, names: VPIANO_ORIGINALS },
  groups: [ // MIDI Implementation; the sizes of the user banks from the unit's own memory image, the presets from its files
    user('User tones', 87, 2048, 'zcore'), bank('PR-A', 87, 92, 'zcore', PRESETS['PR-A']), bank('PR-B', 87, 64, 'zcore', PRESETS['PR-B']), bank('PR-C', 87, 68, 'zcore', PRESETS['PR-C']), bank('PR-D', 87, 69, 'zcore', PRESETS['PR-D']), bank('PR-E', 87, 78, 'zcore', PRESETS['XV-5080']), bank('CMN', 87, 85, 'zcore', PRESETS.COMMON),
    user('User kits', 86, 128, 'kit'), bank('PR-A drums', 86, 64, 'kit', PRESETS['PR-A DRUM']), bank('CMN drums', 86, 65, 'kit', PRESETS['CMN DRUM']),
    user('User SN-A tones', 89, 256, 'sna'), bank('SN-A', 89, 65, 'sna', SNA_TONES), user('User V-Piano tones', 90, 128, 'vpiano'), bank('V-Piano', 90, 64, 'vpiano', VPIANO_TONES),
  ],
  exz: [{ name: 'EXZ tones (93)', msb: 93, kind: 'zcore' }, { name: 'EXZ tones (101)', msb: 101, kind: 'zcore' }, { name: 'EXZ kits (92)', msb: 92, kind: 'kit' }, { name: 'EXZ kits (100)', msb: 100, kind: 'kit' }, { name: 'EXSN tones (105)', msb: 105, kind: 'exsn' }],
  lists: {
    arp: ARP_STYLES, chord: CHORD_FORMS, instruments: SNA_INSTRUMENTS,
    variations: {
      'Fingered Bass': ['Slap', 'Harmonics'], 'Fretless Bass': ['Staccato', 'Harmonics'], Harp: ['Nail'], 'Violin 1': BOW, 'Violin 2': BOW, Viola: BOW, 'Cello 1': BOW, 'Cello 2': BOW, Contrabass: BOW, Erhu: ['Staccato', 'Ornament'], Strings: BOW, 'Marcato Strings': BOW,
      Trumpet: HORN, 'Mute Trumpet': HORN, Trombone: HORN, Oboe: ['Staccato'], Clarinet: ['Staccato'], 'Uilleann Pipes': PIPE, 'Bag Pipes': PIPE, Piccolo: ['Staccato'], 'Pan Flute': ['Staccato', 'Flutter'], 'Alto Sax': SAX, 'Tenor Sax': SAX, 'Baritone Sax': SAX, 'London Choir': ['Voice Woo'],
    },
  },
  demo: [['V-Piano', 0], ['PR-A', 0], ['SN-A', 0], ['PR-D', 100], ['PR-A', 4], ['EXSN tones (105)', 0], ['CMN', 0], ['PR-B', 10], ['PR-C', 5], ['CMN drums', 0]],
  unitSetup: [
    { name: 'Receive Exclusive', value: 'ON', where: 'SYSTEM: MIDI', need: 'everything this editor reads and sends.', required: true },
    { name: 'Device ID', value: '17', where: 'SYSTEM: MIDI', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: 'Transmit Edit Data', value: 'ON', where: 'SYSTEM: MIDI', need: 'following what you change on the unit. It is OFF at first.' },
  ],
  coverage: 'Edits the scene of a FANTOM-6, 7 or 8 with its 16 zones, ZEN-Core, V-Piano, SN-A and EXSN tones, drum kits and their instruments, analog filter, vocoder and system settings. Scenes and tones are stored on the unit itself. Built from Roland\'s documents and the readable part of update 3.02. Not checked on hardware.',
});
export default def;
