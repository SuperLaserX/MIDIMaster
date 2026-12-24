// The device definitions of the E-mu SP-12 and SP-1200: for both the app is the MidiDisk drive (emu-mididisk.js,
// page emu-mididisk-page.js). Neither unit has a message for a sound or a setting: no editor pages. The unit is the
// master of the drive: it starts every save and load from its panel, and the app answers.

import { isFrame, CMD, REFUSED, PACKED } from './emu-mididisk.js';
import { simulate } from './emu-mididisk-unit.js';

const UNIT = ['status?', 'end of the work', 'format', 'the place of the blocks sent', 'read blocks', 'ready for a block', 'blocks'];
/** A MidiDisk message in words, for the MIDI monitor and the SysEx Console. */
export function describe(raw) {
  if (!isFrame(raw)) return null;
  const c = raw[3], n = raw.length;
  if (c === CMD.DONE && n === 5) return 'MidiDisk drive: done';
  if (c === REFUSED && n === 5) return 'MidiDisk drive: refused';
  if (c & 0x40 && n === 5) return `MidiDisk drive: ${c & 1 ? (c & 2 ? 'a protected disk is in' : 'a disk is in') : 'no disk'}`;
  if (c === CMD.DATA) return `MidiDisk: ${(n - 5) / PACKED === 1 ? '1 block' : `${Math.floor((n - 5) / PACKED)} blocks`}`;
  if ((c === CMD.READ || c === CMD.WRITE) && n === 8) return `MidiDisk unit: ${c === CMD.READ ? 'read' : 'store'} ${raw[6]} block${raw[6] === 1 ? '' : 's'} ${c === CMD.READ ? 'from' : 'up to'} block ${(raw[4] << 8) | raw[5]}`;
  return `MidiDisk unit: ${UNIT[c] || 'message'}`;
}

/** The drive opens with the device (not only with its page): the unit can start a function at any time. */
const open = (g) => import('./emu-mididisk-page.js').then((m) => m.stationOf(g).ready);

export function midiDiskDef(model, { coverage, unitSetup }) {
  return {
    coverage,
    sysex: { manufacturer: [0x18] },
    deviceId: false, identity: false, // its messages carry no device number, and it answers no identity request
    unitSetup,
    simulate: () => simulate(model),
    recognise: () => false, // nothing of it is a sound or a dump for the library
    isOwn: (raw) => isFrame(raw),
    isRequest: () => false,
    describe,
    restore: open,
    pages: [{
      key: 'mididisk', label: 'MidiDisk', icon: '⇪', first: true,
      view: (root, g) => {
        let v = null, gone = false;
        import('./emu-mididisk-page.js').then((m) => { if (!gone) v = m.midiDiskPage(root, g, model); }).catch((err) => g.error?.(err, 'MidiDisk'));
        return { destroy: () => { gone = true; v?.destroy?.(); } };
      },
    }],
    objects: [],
  };
}
