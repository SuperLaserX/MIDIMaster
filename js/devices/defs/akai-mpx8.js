// Akai MPX8 (2012): kits of 8 pads, on internal sounds or WAV files, from its SD card. Everything here is from its own OS (1.1.01),
// run in an emulator (tools/akai/mpx8.mjs, check_mpx8.mjs); docs/devices/akai-mpx8.md.
//
// Over MIDI the unit takes notes on channel 10 (its pads, by their notes) and the two "off" controllers. It has no program changes and
// no SysEx that reads or writes a kit: kits are files on the card only (akai-mpx8-card.js).
import { writeParam } from '../../core/model/memmap.js';
import { mpxKit } from './akai-mpx-common.js';
import * as F from './akai-mpx8-files.js';
import * as P from './akai-mpx8-params.js';
import * as T from './akai-mpx8-translate.js';
import * as C from './akai-mpx8-card.js';
import { samples } from './akai-mpx8-samples.js';

const KIT_PARAMS = P.kitParams(), KITS = new Map(KIT_PARAMS.map((p) => [p.key, p]));
const set = (d, key, v) => writeParam(d, KITS.get(key), v);
const { openFile, saveFile, saveCard, padMaps, param, files } = mpxKit({ F, P, C, KITS, model: 'MPX8', kind: 'mpx8' });

const kitGrid = {
  label: 'Pads', section: 'pads', keepOrder: true, octave: -2, maps: padMaps,
  columns: [['loc', 'LOC', 'INT: a sound of the unit. CARD: a WAV file of the card'], ['any', 'Sound', 'The internal sound, or the WAV file'], ['tun', 'TUNE', 'Semitones'], ['rev', 'REV', 'Reverb'], ['trg', 'TRIG', 'One shot, hold or loop'], ['vol', 'LEV', 'Level'], ['pan', 'PAN', 'L4 to R4'], ['mid', 'MID', 'The note the pad sends and is played by']].map(([key, label, help]) => ({ key, label, help })),
  param,
  channel: () => 9, // the unit takes notes on channel 10 only
  playTitle: 'Play a pad on the MPX8 when its name is clicked, with the kit it plays now',
};

// ---------------------------------------------------------------- demo mode: kits and file names of the editor's own
const demoWaves = () => ['DEMOKICK', 'DEMOSNR', 'DEMOLOOP', 'DEMOBELL'].map((n) => F.waveOfFile(`${n}.WAV`));
function demoKit(name, k) {
  const d = F.makeKit(name), w = demoWaves(), card = (p, a) => { F.setOnCard(d, p, 1); F.setWave(d, p, w[a]); };
  if (k) { card(0, 0); card(1, 1); set(d, 'p1.rev', 4); }
  if (k === 2) { card(4, 2); set(d, 'p4.trg', 2); card(7, 3); set(d, 'p7.trg', 1); }
  set(d, 'p2.pan', -2); set(d, 'p3.pan', -2); set(d, 'p5.tun', k); set(d, 'p6.pan', 3);
  return d;
}
const demoCard = () => C.memoryCard(Object.fromEntries(['DEMO_A', 'DEMO_B', 'DEMO_C'].map((n, i) => [`${n}.KIT`, F.writeKit(demoKit(n, i))])), demoWaves(), 'Demo card', [{ name: 'Wide bell.wav', why: '24 bits' }]);
function simulate() {
  const st = { notes: [] };
  return { state: st, handle(b) { if (b[0] === 0x99 && b[2]) st.notes.push(b[1]); return []; } };
}

const cardPage = { key: 'mpx8-card', label: 'Card', icon: '▤', view: (root, g) => { if (g.demo && !C.cardOf(g)) C.setCard(g, demoCard()); return C.cardPage(root, g, def); } };

const def = {
  coverage: 'Edits the kit files on the MPX8\'s SD card: 8 pads with every setting of the unit, and the WAV files they play. The MPX8 sends and takes no kits over MIDI. Live over MIDI: pads. Not covered: the eight kits in the unit, which no message can reach. Checked with its own OS in an emulator, not on hardware.',
  // no def.sysex: the unit has no SysEx for its kits
  deviceId: false,
  identity: false, defaultChannel: 9,
  sds: false, // its samples are files, on the Samples page of its own
  link: ({ output }) => (/mpx8/i.test(output) ? { key: 'usb', label: 'USB', can: ['notes'], note: 'Notes on channel 10 play the pads.' } : { key: 'din', label: 'MIDI', can: ['notes'], note: 'Notes on channel 10 play the pads.' }),
  unitSetup: [
    { name: 'SD card', value: 'in a card reader', where: 'on this computer', need: 'opening its kits here.', more: 'The MPX8 does not show its card to a computer. Eject the card on the computer before you put it back into the MPX8.' },
  ],
  describe: () => null,
  recognise: () => false,
  isOwn: () => false,
  isRequest: () => false,
  simulate,
  libraryItems: () => [],
  pages: [cardPage, samples],
  files,
  objects: [{
    key: 'kit', page: 'Kit', icon: '▦', label: 'Kit', size: F.KIT, init: () => F.makeKit(), notLive: true,
    params: KIT_PARAMS, cols: 4,
    sections: [{ key: 'pads', label: 'Pads' }, { key: 'pad', label: 'Pad' }],
    layout: ['Pads', 'Pad', 'Sound', 'Values'].map((group) => ({ group })),
    kit: kitGrid,
    name: F.kitName, setName: F.setKitName,
    nameField: { length: F.NAME_LENGTH, upper: true, chars: F.NAME_CHARS, help: 'The name of the file on the card: 8 capital letters and digits. The MPX8 shows only the number of the kit', get: F.kitName, set: F.setKitName },
    category: () => 'drums', patchKinds: ['rhythm'],
    toCommon: T.kitToCommon, fromCommon: T.kitFromCommon,
    note: 'A kit is a file on the SD card: changes are heard after it is saved there and selected again on the MPX8.',
    actions: [
      { label: 'Save to card', title: 'As a new kit or in place of one, read back to check', run: saveCard },
      { label: 'Open kit file', title: 'A single .KIT file', run: openFile },
      { label: 'Save as file', title: 'A .KIT file on this computer', run: saveFile },
    ],
  }],
  midiNotes: ['Kits: files in the KITS folder of its SD card. WAV files: in the main folder of the card.', 'Live: notes on channel 10 play the pads set to them. The pads send notes and pressure on channel 10.'],
};
export default def;
export const _test = { KIT_PARAMS, demoKit, demoCard, demoWaves, padMaps, saveCard, saveFile, openFile };
