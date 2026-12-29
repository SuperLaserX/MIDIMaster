// Akai MPX16 (2014): kits of 16 pads, on internal sounds or WAV files, from its SD card. Everything here is from its own OS (1.0.19;
// Cortex-M), run in an emulator (tools/akai/check_mpx16.py); docs/devices/akai-mpx16.md.
//
// Over MIDI the unit takes notes on channel 1 (its pads, by their notes) and, over USB only, program changes for its ten own kits.
// It has no SysEx that reads or writes a kit and answers no identity request: kits are files on the card only (akai-mpx16-card.js).
import { writeParam } from '../../core/model/memmap.js';
import { mpxKit } from './akai-mpx-common.js';
import * as F from './akai-mpx16-files.js';
import * as P from './akai-mpx16-params.js';
import * as T from './akai-mpx16-translate.js';
import * as C from './akai-mpx16-card.js';
import { samples } from './akai-mpx16-samples.js';

const KIT_PARAMS = P.kitParams(), KITS = new Map(KIT_PARAMS.map((p) => [p.key, p]));
const set = (d, key, v) => writeParam(d, KITS.get(key), v);
const USB = /mpx16/i;

const kitTools = mpxKit({ F, P, C, KITS, model: 'MPX16', kind: 'mpx16' });
const { openFile, saveFile, saveCard, param, files } = kitTools;
export const { padMaps } = kitTools;

const kitGrid = {
  label: 'Pads', section: 'pads', keepOrder: true, octave: -2, maps: padMaps,
  columns: [['loc', 'LOC', 'INT: a sound of the unit. CARD: a WAV file of the card'], ['any', 'Sound', 'The internal sound, or the WAV file'], ['vol', 'VOL', 'Volume'], ['pan', 'PAN', 'L50 to R50'], ['rev', 'REV', 'Reverb'], ['tun', 'TUN', 'Semitones'], ['mid', 'MID', 'The note the pad sends and is played by'], ['trg', 'TRG', 'One shot, loop or hold'], ['cg', 'C.G', 'Choke group'], ['mp', 'M/P', 'Mono or poly'], ['vel', 'VEL', 'Velocity on or off']].map(([key, label, help]) => ({ key, label, help })),
  param,
  channel: () => 0, // the unit takes notes on channel 1 only
  playTitle: 'Play a pad on the MPX16 when its name is clicked, with the kit it plays now',
  note: 'The other values of pads with a WAV file are on the Pad tab.',
};

// ---------------------------------------------------------------- demo mode: kits and file names of the editor's own
const demoWaves = () => ['DEMOKICK', 'DEMOSNR', 'DEMOCLAP', 'DEMOLOOP', 'DEMOBELL', 'DEMOVOX'].map((n) => F.waveOfFile(`${n}.WAV`));
function demoKit(name, k) {
  const d = F.makeKit(name), w = demoWaves(), card = (p, a) => { F.setOnCard(d, p, 1); F.setWave(d, p, w[a]); };
  if (k) { card(0, 0); card(1, 1); set(d, 'p1.ad', 60); }
  if (k === 2) { card(4, 2); card(8, 3); set(d, 'p8.trg', 1); card(9, 4); set(d, 'p9.cut', 70); set(d, 'p9.ef', 40); set(d, 'p9.fd', 30); card(14, 5); }
  set(d, 'p2.pan', -20); set(d, 'p3.pan', -20); set(d, 'p1.rev', 20 + 10 * k); set(d, 'p6.tun', k); set(d, 'p10.vel', 1); set(d, 'p10.mp', 1);
  return d;
}
const demoCard = () => C.memoryCard(Object.fromEntries(['DEMO_A', 'DEMO_B', 'DEMO_C'].map((n, i) => [`${n}.KIT`, F.writeKit(demoKit(n, i))])), demoWaves(), 'Demo card', [{ name: 'Wide bell.wav', why: '24 bits' }]);
function simulate() {
  const st = { kit: 0, notes: [] };
  return { state: st, handle(b) { if (b[0] === 0xc0) st.kit = b[1] < F.PRESETS ? b[1] : 0; if (b[0] === 0x90 && b[2]) st.notes.push(b[1]); return []; } };
}

const cardPage = { key: 'mpx16-card', label: 'Card', icon: '▤', view: (root, g) => { if (g.demo && !C.cardOf(g)) C.setCard(g, demoCard()); return C.cardPage(root, g, def); } };

const def = {
  coverage: 'Edits the kit files on the MPX16\'s SD card: 16 pads with every setting of the unit, and the WAV files they play. The MPX16 sends and takes no kits over MIDI. Live over MIDI: pads; over USB also the ten kits in the unit. Not covered: changes to those ten kits, and the recorder. Checked with its own OS in an emulator, not on hardware.',
  // no def.sysex: the unit has no SysEx for its kits and does not answer the identity request
  deviceId: false,
  identity: false,
  sds: false, // its samples are files, on the Samples page of its own
  link: ({ output }) => (USB.test(output) ? { key: 'usb', label: 'USB', can: ['notes', 'pc'], note: 'Notes on channel 1 play the pads. Program changes select the kits in the unit.' } : { key: 'din', label: 'MIDI', can: ['notes'], note: 'Notes on channel 1 play the pads. Program changes work only over USB.' }),
  linkNeeds: { pc: 'the USB connection' },
  unitSetup: [
    { name: 'Card reader mode', value: 'hold MAIN and switch on', where: 'USB connected', need: 'opening its card here without a card reader.', more: 'The MPX16 does not play in this mode. Eject the card on the computer, then switch the MPX16 off and on to leave.' },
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
    layout: ['Pads', 'Pad', 'Sound', 'MIX', 'SMPLE', 'ENVS', 'FILT', 'UTIL'].map((group) => ({ group })),
    kit: kitGrid,
    name: F.kitName, setName: F.setKitName,
    nameField: { length: F.NAME_LENGTH, upper: true, chars: F.NAME_CHARS, help: 'The name of the file on the card: 8 capital letters and digits. The MPX16 shows only the number of the kit', get: F.kitName, set: F.setKitName },
    category: () => 'drums', patchKinds: ['rhythm'],
    toCommon: T.kitToCommon, fromCommon: T.kitFromCommon,
    note: 'A kit is a file on the SD card: changes are heard after it is saved there and selected again on the MPX16. The start, end, envelopes and filter work on WAV files only.',
    actions: [
      { label: 'Save to card', title: 'As a new kit or in place of one, read back to check', run: saveCard },
      { label: 'Open kit file', title: 'A single .KIT file', run: openFile },
      { label: 'Save as file', title: 'A .KIT file on this computer', run: saveFile },
    ],
  }],
  midiNotes: ['Kits: files in the KITS folder of its SD card. WAV files: in the main folder of the card.', 'Live: notes on channel 1 play the pads set to them. Over USB, program changes 1 to 10 on channel 1 select the kits in the unit. The pads send notes on channel 10.'],
};
export default def;
export const _test = { KIT_PARAMS, demoKit, demoCard, demoWaves, padMaps, saveCard, saveFile, openFile };
