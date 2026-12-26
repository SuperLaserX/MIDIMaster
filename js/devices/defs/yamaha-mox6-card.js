// Yamaha MOX6 and MOX8: their files on a USB device, from files of their operating system 1.02 (docs/devices/yamaha-mox6.md).
import def from './yamaha-mox6.js';
import { xsCard } from './yamaha-xs-card.js';

export const card = xsCard({
  def, name: 'MOX6 / MOX8', product: ' 8J59', letter: 'X', endings: [4], file: 'MOX',
  parts: {
    all: ['NVC', 'DVC', 'PFM', 'MST', 'ARP', 'SCH', 'SNG', 'SMT', 'PST', 'PTN', 'PMT', 'PCH', 'PPT', 'MXV', 'WFM', 'SYS', 'RMT'],
    voices: ['NVC', 'DVC', 'WFM'], songs: ['SNG', 'SMT', 'PST', 'MXV', 'SCH', 'WFM'], patterns: ['PTN', 'PMT', 'PCH', 'PPT', 'MXV', 'WFM'], arpeggios: ['ARP', 'WFM'],
  },
  sizes: { NVC: 1740, DVC: 3758, PFM: 846, MST: 96, RMT: 339 }, system: 81464, templates: 32, templatesAt: 0xb69, arpMemory: 0x0ce90638, chainFill: 0x7d, firstNo: { voices: 0x80000, performances: 0x400000 },
  media: 'USB device', offline: 'songs, patterns and arpeggios', rest: 'voices, performances, masters, arpeggios, remote templates and system settings', alone: 'Songs, patterns and arpeggios', types: 'AllVoice, AllSong, AllPattern, AllArp',
});
