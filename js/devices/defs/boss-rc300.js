// Boss RC-300 Loop Station: 3 stereo loop tracks, 99 memories, one Loop FX, rhythm, 8 assigns. Everything here is from its own OS (1.05; ARM), whose file reader,
// writer and texts were run in an emulator (tools/boss/rc); docs/devices/boss-rc300.md.
//
// Over MIDI it takes program changes (memories), control changes (assigns) and the identity request; no SysEx for its settings.
// Memories, setup and loops are files on its own drive, which it shows a computer in USB mode "Storage" (boss-rc-drive.js).
import * as F from './boss-rc300-files.js';
import * as P from './boss-rc300-params.js';
import * as C from './boss-rc300-drive.js';
import { toCommon, fromCommon } from './boss-rc300-translate.js';

export { simulate } from './boss-rc300-drive.js';
const { drive } = C, upTo = (n) => Array.from({ length: n }, (_, i) => i), NO_CURVE = { envelope: false };
export const { demoFiles, demoDrive } = drive;

const memory = {
  key: 'memory', navGroup: 'sounds', page: 'Memory', icon: '◆', label: 'Memory', size: F.SIZE, init: () => F.makeMemory('INIT MEMORY'), notLive: true, params: P.MEMORY_PARAMS, cols: 3,
  sections: [['tracks', 'Tracks'], ['rhythm', 'Rhythm'], ['memory', 'Memory and recording'], ['fx', 'Loop FX'], ['assigns', 'Assigns']].map(([key, label]) => ({ key, label })),
  layout: [...['Track 1', 'Track 2', 'Track 3', 'Rhythm', 'Memory', 'Recording', 'Loop FX', 'Effect buttons'].map((group) => ({ group })), { group: 'Assigns', wide: true, rows: upTo(8).map((i) => ({ label: `Assign ${i + 1}`, keys: P.MEMORY_PARAMS.filter((p) => p.section === 'assigns' && p.key.endsWith(`.${i + 1}`)).map((p) => p.key) })) }],
  groupInfo: Object.fromEntries(['Track 1', 'Track 2', 'Track 3', 'Loop FX', 'Assigns'].map((x) => [x, NO_CURVE])),
  name: F.nameOf, setName: F.setName, nameField: { length: F.NAME, get: F.nameOf, set: F.setName, chars: (c) => c >= 32 && c < 127, help: '16 characters: letters, digits and signs' },
  patchKinds: ['effect'], toCommon, fromCommon, generator: false,
  note: 'The RC-300 takes memories only as files on its drive. Changes are heard after Save to drive, once you have ejected the drive.',
  actions: [{ label: 'Save to drive', title: 'In place of one of the 99 memories, read back to check', run: drive.saveMemoryPage }],
};
const system = {
  key: 'system', page: 'Setup', icon: '⚙', label: 'Setup', size: F.SYS_SIZE, init: F.makeSystem, notLive: true, params: P.SYSTEM_PARAMS, cols: 2, mainlib: false, generator: false, name: () => '',
  layout: ['General', 'Pedals', 'Outputs', 'USB', 'MIDI'].map((group) => ({ group })),
  note: 'The setup is one file on the drive: open the drive first, change it here, then save.',
  actions: [
    { label: 'Read from drive', title: 'The setup as it is on the drive', run: drive.readSystemPage },
    { label: 'Save to drive', title: 'Replace the setup on the drive, read back to check', run: drive.saveSystemPage },
  ],
};

const def = {
  coverage: 'Edits the 99 memories (tracks, rhythm, Loop FX, 8 assigns), the setup and the loops on the RC-300\'s own USB drive: it sends and takes none of them over MIDI. Loops go both ways as WAV files. Over MIDI: memory selection. Checked with its own OS 1.05 in an emulator, not on a unit.',
  deviceId: false, keyboard: false,
  identity: { family: [0x5c, 0x02] },
  unitSetup: [
    { name: 'USB Mode', value: 'Storage', where: 'System, USB', need: 'opening its memories, setup and loops here.', more: 'With Audio the USB connection carries sound and MIDI instead. The MIDI sockets work with both.' },
    { name: 'MIDI Rx Ch', value: 'the channel of this connection', where: 'System, MIDI', need: 'loading memories on the unit from the editor.', more: 'With Omni on, any channel works.' },
  ],
  describe: () => null, recognise: () => false, isOwn: () => false, isRequest: () => false,
  simulate: C.simulate, libraryItems: () => [],
  pages: [{ key: 'rc300-drive', label: 'Drive', icon: '▤', view: drive.withDemo((root, g) => drive.drivePage(root, g, def)) }, { key: 'rc300-loops', label: 'Loops', icon: '∿', view: drive.withDemo(drive.loopsPage) }],
  objects: [memory, system],
  midiNotes: ['Memories, setup and loops: files on its USB drive (USB Mode: Storage).', 'Program changes 1 to 99 select the memories.', 'Control changes 1 to 31 and 64 to 95 work as sources of the assigns.'],
};
export default def;
export const _test = { demoMemory: C.demoMemory };
