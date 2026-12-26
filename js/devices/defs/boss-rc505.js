// Boss RC-505 Loop Station: 5 loop tracks, 99 memories, input and track effects, rhythm, 16 assigns. Everything here is from its own OS (2.01; ARM), whose file
// reader, writer and texts were run in an emulator (tools/boss/rc); docs/devices/boss-rc505.md.
//
// Over MIDI it takes program changes (memories), control changes (assigns) and the identity request; no notes and no SysEx for its
// settings. Memories, setup and loops are files on its own drive, which it shows a computer in USB mode "Storage" (boss-rc-drive.js).
import * as F from './boss-rc505-files.js';
import * as P from './boss-rc505-params.js';
import * as C from './boss-rc505-drive.js';
import { toCommon, fromCommon } from './boss-rc505-translate.js';

export { demoFiles, demoDrive, simulate } from './boss-rc505-drive.js';
const upTo = (n) => Array.from({ length: n }, (_, i) => i), { drive } = C;

// ---------------------------------------------------------------- pages
const NO_CURVE = { envelope: false }, keysOf = (re) => P.MEMORY_PARAMS.filter((p) => re.test(p.key)).map((p) => p.key);
const memory = {
  key: 'memory', navGroup: 'sounds', page: 'Memory', icon: '◆', label: 'Memory', size: F.MEM.size, init: () => F.makeMemory(), notLive: true, params: P.MEMORY_PARAMS, cols: 3,
  sections: [['tracks', 'Tracks'], ['rhythm', 'Rhythm'], ['master', 'Master and options'], ['input', 'Input FX'], ['track', 'Track FX'], ['assigns', 'Assigns']].map(([key, label]) => ({ key, label })),
  layout: [
    ...upTo(5).map((i) => ({ group: `Track ${i + 1}` })),
    ...['Rhythm', 'Master', 'Recording', 'Playing', 'Phones', 'All start', 'All stop', 'Input FX', 'Input FX A', 'Input FX B', 'Input FX C', 'Track FX', 'Track FX A', 'Track FX B', 'Track FX C'].map((group) => ({ group })),
    { group: 'Assigns', wide: true, rows: upTo(16).map((i) => ({ label: `Assign ${i + 1}`, keys: keysOf(new RegExp(`^assign${i + 1}\\.`)) })) },
  ],
  groupInfo: { ...Object.fromEntries([...upTo(5).map((i) => `Track ${i + 1}`), 'Assigns', ...['Input FX', 'Track FX'].flatMap((x) => [x, `${x} A`, `${x} B`, `${x} C`])].map((x) => [x, NO_CURVE])) },
  name: F.nameOf, setName: F.setName, nameField: { length: F.NAME, get: F.nameOf, set: F.setName, chars: (c) => c >= 32 && c < 127, help: '12 characters: letters, digits and signs' },
  patchKinds: ['effect'], toCommon, fromCommon, generator: false,
  note: 'The RC-505 takes memories only as files on its drive. Changes are heard after Save to drive, once you have ejected the drive.',
  actions: [{ label: 'Save to drive', title: 'In place of one of the 99 memories, read back to check', run: drive.saveMemoryPage }],
};
const system = {
  key: 'system', page: 'Setup', icon: '⚙', label: 'Setup', size: F.SYS.size, init: () => F.make(F.SYS), notLive: true, params: P.SYSTEM_PARAMS, cols: 2, mainlib: false, generator: false, name: () => '',
  layout: ['General', 'Inputs and outputs', 'USB', 'MIDI'].map((group) => ({ group })),
  note: 'The setup is one file on the drive: open the drive first, change it here, then save.',
  actions: [
    { label: 'Read from drive', title: 'The setup as it is on the drive', run: drive.readSystemPage },
    { label: 'Save to drive', title: 'Replace the setup on the drive, read back to check', run: drive.saveSystemPage },
  ],
};

const def = {
  coverage: 'Edits the 99 memories (tracks, rhythm, input and track effects, 16 assigns), the setup and the loops on the RC-505\'s own USB drive: it sends and takes none of them over MIDI. Loops go both ways as WAV files. Over MIDI: memory selection. Checked with its own OS 2.01 in an emulator, not on a unit.',
  deviceId: false, keyboard: false,
  identity: { family: [0x72, 0x02] },
  unitSetup: [
    { name: 'USB mode', value: 'Storage', where: 'System, USB', need: 'opening its memories, setup and loops here.', more: 'With Audio/MIDI the USB connection carries sound and MIDI instead. The MIDI sockets work with both.' },
    { name: 'MIDI Rx Ch', value: 'the channel of this connection', where: 'System, MIDI', need: 'loading memories on the unit from the editor.', more: 'With Omni on, any channel works.' },
  ],
  describe: () => null, recognise: () => false, isOwn: () => false, isRequest: () => false,
  simulate: C.simulate, libraryItems: () => [],
  pages: [{ key: 'rc505-drive', label: 'Drive', icon: '▤', view: drive.withDemo((root, g) => drive.drivePage(root, g, def)) }, { key: 'rc505-loops', label: 'Loops', icon: '∿', view: drive.withDemo(drive.loopsPage) }],
  objects: [memory, system],
  midiNotes: ['Memories, setup and loops: files on its USB drive (USB mode: Storage).', 'Program changes 1 to 99 select the memories.', 'Control changes 1 to 31 and 64 to 95 work as sources of the assigns.'],
};
export default def;
export const _test = { demoMemory: C.demoMemory, saveMemory: drive.saveMemoryPage, saveSystem: drive.saveSystemPage };
