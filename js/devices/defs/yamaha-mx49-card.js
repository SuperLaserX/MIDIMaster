// Yamaha MX49 and MX61: their file on a USB device, from a file of their operating system 1.01 (docs/devices/yamaha-mx49.md). The unit saves one kind
// of file, with everything; it has no songs, patterns and user arpeggios, and plays WAV and MIDI files from the device.
import def from './yamaha-mx49.js';
import { xsCard } from './yamaha-xs-card.js';

export const card = xsCard({
  def, name: 'MX49 / MX61', product: ' 8M24', letter: 'X', endings: [5], file: 'MX', names: 16, voiceName: 10,
  order: {
    voice: ['400000', '403000', '400300', '400600', [8, ['410000', '420000']]], drum: ['460000', '463000', '460300', '460800', [73, ['470000']]],
    performance: ['360000', '363000', '360100', '360200', '361000', [16, ['370000', '380000']]], remote: ['010000', [12, ['011000']]], system: ['000000', '000500', '000600', '003000'],
  },
  parts: { all: ['NVC', 'DVC', 'PFM', 'SYS', 'RMT'] }, sizes: { NVC: 1558, DVC: 3576, PFM: 2336, RMT: 339 }, system: 112, plainRoot: true,
  firstNo: { voices: 0x80000, performances: 0x300000 }, // the performances start at 400000h: their memory over MIDI is 50h, not the 40h of the others
  media: 'USB device', offline: 'a whole file of the unit', rest: 'voices, drum voices, performances, remote templates and system settings', alone: 'Nothing', types: 'All',
});
