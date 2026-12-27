// Yamaha MOXF6 and MOXF8: their files on a USB device, from files of their operating system 1.12 (docs/devices/yamaha-moxf6.md).
import def from './yamaha-moxf6.js';
import { xsCard } from './yamaha-xs-card.js';
import { ysfcBox } from './yamaha-ysfc.js';

export const card = xsCard({
  def, name: 'MOXF6 / MOXF8', box: ysfcBox({ version: '1.0.4' }), names: 20, letter: 'X', endings: [6], file: 'MOXF',
  parts: {
    all: ['MST', 'PFM', 'NVC', 'DVC', 'MXV', 'ARP', 'PMT', 'PCH', 'PTN', 'SMT', 'SNG', 'SCH', 'SYS', 'RMT'],
    voices: ['NVC', 'DVC'], songs: ['MXV', 'SMT', 'SNG', 'SCH'], patterns: ['MXV', 'PMT', 'PCH', 'PTN'], arpeggios: ['ARP'],
  },
  sizes: { NVC: 1740, DVC: 3758, PFM: 846, MST: 96, RMT: 339 }, system: 81592, templates: 32, templatesAt: 0xbe9, arpeggios: 0x100e08, arpMemory: 0x0da976e0, chainFill: 0x7d, firstNo: { voices: 0x90000, performances: 0x400000 },
  media: 'USB device', offline: 'songs, patterns and arpeggios', rest: 'voices, performances, masters, arpeggios, remote templates and system settings', alone: 'Songs, patterns and arpeggios', types: 'AllVoice, AllSong, AllPattern, AllArp',
});
