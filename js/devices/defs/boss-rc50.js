// Boss RC-50 Loop Station: 99 patches of 3 phrases, a rhythm guide, 6 pedals and an expression pedal. Everything here is from its own OS (1.01; V850E1), whose file
// reader, writer, checks and texts were run in an emulator (tools/boss/rc50_machine.mjs); docs/devices/boss-rc50.md.
//
// Over MIDI it takes program changes (patches), the control changes 1, 7 and 80, and clock; it has no SysEx and does not answer the identity request.
// Patches, setup and loops are files on its own drive (boss-rc-drive.js).
import * as F from './boss-rc50-files.js';
import * as P from './boss-rc50-params.js';
import * as C from './boss-rc50-drive.js';
import { toCommon, fromCommon } from './boss-rc50-translate.js';

export { simulate } from './boss-rc50-drive.js';
const { drive } = C, NO_CURVE = { envelope: false };
export const { demoFiles, demoDrive } = drive;

const patch = {
  key: 'memory', navGroup: 'sounds', page: 'Patch', icon: '◆', label: 'Patch', size: F.SIZE, init: () => F.makeMemory(), notLive: true, params: P.MEMORY_PARAMS, cols: 3,
  sections: [['phrases', 'Phrases'], ['patch', 'Patch and guide'], ['pedals', 'Pedals']].map(([key, label]) => ({ key, label })),
  layout: ['Phrase 1', 'Phrase 2', 'Phrase 3', 'Patch', 'Recording', 'Guide', 'Pedals and control changes', 'EXP range'].map((group) => ({ group })),
  groupInfo: Object.fromEntries(['Phrase 1', 'Phrase 2', 'Phrase 3', 'Patch', 'EXP range'].map((x) => [x, NO_CURVE])),
  name: F.nameOf, setName: F.setName, nameField: { length: F.NAME, get: F.nameOf, set: F.setName, chars: (c) => c >= 32 && c < 127, help: '16 characters: letters, digits and signs' },
  patchKinds: ['effect'], toCommon, fromCommon, generator: false,
  note: 'The RC-50 takes patches only as files on its drive. Changes are heard after Save to drive, once you have ejected the drive.',
  actions: [{ label: 'Save to drive', title: 'In place of one of the 99 patches, read back to check', run: drive.saveMemoryPage }],
};
const system = {
  key: 'system', page: 'Setup', icon: '⚙', label: 'Setup', size: F.SYS_SIZE, init: F.makeSystem, notLive: true, params: P.SYSTEM_PARAMS, cols: 2, mainlib: false, generator: false, name: () => '',
  layout: [...['General', 'Recording', 'Outputs', 'MIDI'].map((group) => ({ group })), { group: 'Pedals', wide: true, rows: P.PEDAL_ROWS }, { group: 'EXP range' }], groupInfo: { 'EXP range': NO_CURVE },
  note: 'The setup is one file on the drive: open the drive first, change it here, then save.',
  actions: [
    { label: 'Read from drive', title: 'The setup as it is on the drive', run: drive.readSystemPage },
    { label: 'Save to drive', title: 'Replace the setup on the drive, read back to check', run: drive.saveSystemPage },
  ],
};

const def = {
  coverage: 'Edits the 99 patches (3 phrases, guide, pedals), the setup and the loops on the RC-50\'s own USB drive: it sends and takes none of them over MIDI. Loops go both ways as WAV files. Over MIDI: patch selection. Checked with its own OS 1.01 in an emulator, not on a unit.',
  deviceId: false, keyboard: false,
  unitSetup: [
    { name: 'USB: Connect PC ?', value: 'WRITE', where: 'SYSTEM/USB button, several times', need: 'opening its patches, setup and loops here.', more: 'Stop phrases and guide first. Press EXIT on the RC-50 after you eject the drive.' },
    { name: 'MIDI Rx Ch', value: 'the channel of this connection', where: 'SYSTEM/USB button, MIDI', need: 'loading patches on the unit from the editor.', more: 'With Omni on, any channel works.' },
  ],
  describe: () => null, recognise: () => false, isOwn: () => false, isRequest: () => false,
  simulate: C.simulate, libraryItems: () => [],
  pages: [{ key: 'rc50-drive', label: 'Drive', icon: '▤', view: drive.withDemo((root, g) => drive.drivePage(root, g, def)) }, { key: 'rc50-loops', label: 'Loops', icon: '∿', view: drive.withDemo(drive.loopsPage) }],
  objects: [patch, system],
  midiNotes: ['Patches, setup and loops: files on its USB drive.', 'Program changes 1 to 99 select the patches.', 'Control changes 1, 7 and 80 do what the pedal settings say.'],
};
export default def;
export const _test = { demoMemory: C.demoMemory };
