// Yamaha MO6 and MO8: their files on a USB device (yamaha-motif-card.js), from files of their operating system 1.02. All but the file with everything
// are Motif ES files, in its layout too: what an MO does not have (plug-in voices, the A/D inputs) stays in them as it is.
import def from './yamaha-mo6.js';
import layout from './yamaha-motif-es.js';
import { motifCard } from './yamaha-motif-card.js';
import { PARTS } from './yamaha-motif-files.js';

const { waves, ...parts } = PARTS; // no waveforms
export const card = motifCard({
  def, layout, name: 'MO6 / MO8', product: 'A0745', letter: 'W', all: { product: ' 8E57', letter: 'M' }, parts, system: 0xcc20, templates: 32, arpMemory: 0x8c6e1a48, chainFill: 0x7d, waveforms: false, plugins: false,
  file: 'MO', media: 'USB device', offline: 'songs, patterns and arpeggios', rest: 'voices, performances, masters, arpeggios and system settings', alone: 'Songs, patterns and arpeggios',
  types: 'AllVoice, AllSong, AllPattern, UserARP',
});
